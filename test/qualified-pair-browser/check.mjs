import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "vite";

const root = await mkdtemp(path.join(os.tmpdir(), "ge-held-pair-"));
const output = path.resolve(
  process.env.GE_HELD_PAIR_OUTPUT || "./held-pair-evidence",
);
await mkdir(output, { recursive: true });
const realMrRoute = process.argv.includes("--real-mr");
const diagnoseFourth = process.argv.includes("--diagnose-fourth");
if (diagnoseFourth && !realMrRoute)
  throw new Error("--diagnose-fourth requires --real-mr");
const fixtureEntry = realMrRoute
  ? "test/apple-review-browser/fixture.html"
  : "test/qualified-pair-browser/fixture.html";
const focusHostSelector = realMrRoute
  ? '[data-review-flow-path][data-flow-current="true"] [data-gd-diff-row-focus]'
  : "[data-gd-diff-row-focus]";
const evidence = {
  schema: 1,
  source: process.env.GITHUB_SHA ?? null,
  qualification: diagnoseFourth
    ? "diagnosis-only actual continuous MR fourth-file owner transition; no full qualification or admission"
    : realMrRoute
      ? "actual RemotePrView MR Full-file route, synthetic native read transport; not packaged or production-enabled"
      : "held synthetic fixture; not packaged or production-enabled",
  scenarios: [],
  status: "incomplete",
};
let server, chrome, socket, closeBrowser, captureFailure;
let primaryFailure;
let diagnosisArmed = false;
const failures = [];
async function until(test, name, timeout = 45000) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    const value = await test();
    if (value) return value;
    await sleep(60);
  }
  throw new Error("Timed out: " + name);
}
try {
  const dist = path.join(root, "dist");
  // Exactly one fixture entry; no Tauri build or normal App/release package.
  await build({
    base: "./",
    build: {
      outDir: dist,
      copyPublicDir: false,
      rolldownOptions: {
        input: path.resolve(fixtureEntry),
      },
    },
  });
  server = createServer(async (req, res) => {
    try {
      const requested = new URL(req.url, "http://127.0.0.1").pathname;
      const p = path.resolve(dist, "." + decodeURIComponent(requested));
      if (!p.startsWith(dist + path.sep)) throw new Error("outside fixture");
      const mime = {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".woff2": "font/woff2",
        ".svg": "image/svg+xml",
      };
      const bytes = await readFile(p);
      res.writeHead(200, {
        "content-type": mime[path.extname(p)] ?? "application/octet-stream",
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
  let stderr = "",
    launchError;
  chrome = spawn(
    process.env.CHROME_BIN || "google-chrome",
    [
      "--headless",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--no-first-run",
      "--remote-debugging-port=0",
      "--window-size=1440,900",
      `--user-data-dir=${path.join(root, "profile")}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"], detached: true },
  );
  // Deliberately retain Chromium sandbox; a missing capability is a failed qualification.
  chrome.on("error", (e) => {
    launchError = e;
  });
  chrome.stderr.on("data", (b) => {
    stderr = (stderr + b).slice(-12000);
  });
  const debuggerURL = await until(() => {
    if (launchError) throw launchError;
    if (chrome.exitCode !== null) throw new Error(stderr);
    return stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
  }, "sandboxed browser");
  const endpoint = new URL(debuggerURL);
  const targets = await (
    await fetch(`http://${endpoint.host}/json/list`)
  ).json();
  socket = new WebSocket(
    targets.find((t) => t.type === "page").webSocketDebuggerUrl,
  );
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener("close", () => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error("CDP socket closed"));
    }
    pending.clear();
  });
  socket.addEventListener("message", (e) => {
    const message = JSON.parse(e.data);
    if (message.method === "Runtime.exceptionThrown")
      failures.push(
        message.params?.exceptionDetails?.exception?.description ??
          "Browser exception",
      );
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.error)
      request.reject(
        new Error(
          `${request.method}: ${JSON.stringify(message.error)}${request.label ? ` [${request.label}]` : ""}`,
        ),
      );
    else request.resolve(message.result);
  });
  const send = (method, params = {}, label) =>
    new Promise((resolve, reject) => {
      const id = ++sequence,
        timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(method + " timed out"));
        }, 45000);
      pending.set(id, { resolve, reject, timer, method, label });
      socket.send(JSON.stringify({ id, method, params }));
    });
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const evaluate = async (expression, label) => {
    const result = await send(
      "Runtime.evaluate",
      {
        expression,
        returnByValue: true,
        awaitPromise: true,
      },
      label ?? expression.slice(0, 160),
    );
    if (result.exceptionDetails)
      throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  captureFailure = async () =>
    evaluate(`(()=>{
    const describe=e=>{if(!e)return null;const r=e.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;const top=document.elementFromPoint(x,y);return {tag:e.tagName,id:e.id,role:e.getAttribute("role"),slot:e.getAttribute("data-slot"),label:e.getAttribute("aria-label"),className:String(e.className).slice(0,150),rect:{x:r.x,y:r.y,width:r.width,height:r.height},visibility:getComputedStyle(e).visibility,top:top?{tag:top.tagName,slot:top.getAttribute("data-slot"),className:String(top.className).slice(0,150)}:null}};
    const host=document.querySelector(${JSON.stringify(focusHostSelector)});
    const dialog=document.querySelector('[role="dialog"]');
    return {url:location.href,active:describe(document.activeElement),host:describe(host),hostOwnsFocus:!!host?.contains(document.activeElement),gotoReady:document.querySelector("[data-goto-ready]")?.getAttribute("data-goto-ready"),searchReady:document.querySelector("[data-search-mr-ready]")?.getAttribute("data-search-mr-ready"),dialog:describe(dialog),dialogText:dialog?.textContent?.slice(0,240),numericInput:describe(dialog?.querySelector('input[inputmode="numeric"]')),visibleRows:[...(host?.querySelectorAll("tr.diff-line[data-line]")??[])].filter(row=>{const r=row.getBoundingClientRect();return r.bottom>0&&r.top<innerHeight}).slice(0,4).map(row=>({index:row.getAttribute("data-line"),rect:describe(row)?.rect})),probe:window.heldPairProbe,realMr:window.heldMrProbe?{reads:window.heldMrProbe.reads.slice(-40),copies:window.heldMrProbe.copies.slice(-3),files:window.heldMrProbe.files,searchTrace:window.heldMrProbe.searchTrace,fourthTrace:window.heldMrProbe.fourthTrace,fourthLast:window.heldMrProbe.fourthSnapshot?.()}:null};
  })()`);
  closeBrowser = () => send("Browser.close");
  const mouse = async ({ x, y }, modifiers = 0) => {
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
      modifiers,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      buttons: 1,
      clickCount: 1,
      modifiers,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      buttons: 0,
      clickCount: 1,
      modifiers,
    });
  };
  const rect = async (selector) =>
    until(
      () =>
        evaluate(
          `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null; const r=e.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;if(r.width<=0||r.height<=0||x<0||y<0||x>=innerWidth||y>=innerHeight)return null;return e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "visible unobscured control " + selector,
    );
  const button = async (name) =>
    until(
      () =>
        evaluate(
          `(()=>{const e=[...document.querySelectorAll("button")].find(b=>(b.getAttribute("aria-label")||b.textContent?.trim())===${JSON.stringify(name)}&&!b.disabled);if(!e)return null;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return r.width&&r.height&&e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "actual button " + name,
    );
  const click = async (selector, modifiers) =>
    mouse(await rect(selector), modifiers);
  const key = async (key, code, modifiers = 0) => {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0),
      modifiers,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0),
      modifiers,
    });
  };
  const goto = async (side, line) => {
    // A trusted click inside a real visible code cell focuses the actual
    // DiffColumns host. Wait for its real focus-dependent action registration
    // before the separate documented Linux Ctrl+G key chord.
    const focusPoint = await until(
      () =>
        evaluate(`(()=>{
      const host=document.querySelector(${JSON.stringify(focusHostSelector)});
      const clip=(host?.closest("[data-mr-review-flow]")??host?.closest("[data-mr-review-scroller]"))?.getBoundingClientRect();
      if(!host||!clip)return null;
      for(const cell of host.querySelectorAll("tr.diff-line td[class*='-content']")){
        const r=cell.getBoundingClientRect(),x=Math.min(r.left+20,r.right-2),y=r.top+r.height/2;
        if(r.width<4||r.height<4||x<Math.max(clip.left,0)||x>Math.min(clip.right,innerWidth)||y<Math.max(clip.top,0)+2||y>Math.min(clip.bottom,innerHeight)-2)continue;
        const hit=document.elementFromPoint(x,y);
        if(hit&&cell.contains(hit)&&!hit.closest("button,input,a,[contenteditable]"))return {x,y};
      }
      return null;
    })()`),
      "visible actual diff code focus target",
    );
    if (diagnosisArmed)
      await evaluate(
        `window.heldMrProbe.fourthRecord?.("goto-hit-before-dispatch",${JSON.stringify(focusPoint)})??null`,
      );
    await mouse(focusPoint);
    if (diagnosisArmed)
      await evaluate(
        'window.heldMrProbe.fourthRecord?.("goto-click-returned")??null',
      );
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(focusHostSelector)})?.contains(document.activeElement)&&document.querySelector("[data-goto-ready]")?.getAttribute("data-goto-ready")==="true"`,
        ),
      "focused actual live Goto action",
    );
    const oldCount = await evaluate("window.heldPairProbe.gotoKeys.length");
    await key("g", "KeyG", 2);
    await until(
      () =>
        evaluate(
          `(()=>{const entry=window.heldPairProbe.gotoKeys[${oldCount}];return !!entry?.trusted&&entry.inDiff&&entry.consumed})()`,
        ),
      "trusted Ctrl+G consumed by actual hotkey listener",
    );
    await until(
      () =>
        evaluate(
          `document.querySelector('[role="dialog"]')?.textContent?.includes("Go to source line")`,
        ),
      "actual Goto dialog title",
    );
    const input = '[role="dialog"] input[inputmode="numeric"]';
    await click(input);
    await key("a", "KeyA", 2);
    await send("Input.insertText", { text: String(line) });
    const radio = side === "old" ? 0 : 1;
    await click(
      `[role="dialog"] fieldset label:nth-of-type(${radio + 1}) input`,
    );
    await mouse(await button("Go to line"));
    await until(
      () => evaluate('!document.querySelector("[role=dialog]")'),
      "Goto dialog closes",
    );
  };
  const visiblePhysical = async (side, line, expected) => {
    const q = `span[data-line-${side}-num="${line}"],td[data-side="${side}"] span[data-line-num="${line}"],tr[data-side="${side}"] td span[data-line-num="${line}"]`;
    return until(
      () =>
        evaluate(
          `(()=>{for(const n of (document.querySelector(${JSON.stringify(focusHostSelector)})?.querySelectorAll(${JSON.stringify(q)})??[])){const row=n.closest("tr");const r=row?.getBoundingClientRect(),clip=(row?.closest("[data-mr-review-flow]")??row?.closest("[data-mr-review-scroller]"))?.getBoundingClientRect();if(!row||!r||r.top<Math.max(0,clip?.top??0)-1||r.bottom>Math.min(innerHeight,clip?.bottom??innerHeight)+1)continue;const cell=row.querySelector(".diff-line-${side}-content")||row; if(cell.textContent.includes(${JSON.stringify(expected)}))return true;}return false;})()`,
        ),
      "physical line " + side + " " + line,
    );
  };
  const countFor = (i) => (i % 5 === 0 ? 5000 : i % 3 === 0 ? 2500 : 160);
  const fixtureURL = `http://127.0.0.1:${server.address().port}/${fixtureEntry}`;
  async function open(mode, layout) {
    await send("Page.navigate", {
      url: `${fixtureURL}?mode=${mode}&layout=${layout}`,
    });
    await until(
      () =>
        evaluate(
          `location.search===${JSON.stringify(`?mode=${mode}&layout=${layout}`)}&&document.querySelector("#active-file")?.textContent==="src/synthetic-0.txt"&&document.documentElement.dataset.heldMode===${JSON.stringify(mode)}&&document.documentElement.dataset.heldLayout===${JSON.stringify(layout)}`,
        ),
      "fixture mount",
    );
    await visiblePhysical("new", 1, "file-0 line-1 before");
    assert.equal(
      await evaluate(
        '!!document.querySelector("[data-qualified-pair-viewport]")',
      ),
      mode === "qualified",
    );
  }
  if (realMrRoute) {
    // Actual RemotePrView / real PrFilesPane / PrContinuousFiles file rail,
    // native immutable comparison acquisition and prior source safety caps.
    const cardSelector = '[data-review-flow-path][data-flow-current="true"]';
    const pathSelector = (path) => `[role="treeitem"][data-path="${path}"]`;
    const current = async (path) =>
      until(
        () =>
          evaluate(
            `document.querySelector(${JSON.stringify(cardSelector)})?.getAttribute("data-review-flow-path")===${JSON.stringify(path)}`,
          ),
        "actual selected MR file card " + path,
      );
    const select = async (path) => {
      // Flat actual file tree avoids fixture-only manual path setters.
      const row = pathSelector(path);
      if (!(await evaluate(`!!document.querySelector(${JSON.stringify(row)})`)))
        await mouse(await button("Switch to flat list"));
      const r = await rect(row);
      await mouse(r);
      await current(path);
    };
    for (const flow of diagnoseFourth
      ? ["continuous"]
      : ["single", "continuous"]) {
      for (const mode of diagnoseFourth
        ? ["qualified"]
        : ["vendor", "qualified"]) {
        const scenario = { mode, flow, files: [], fallbacks: [] };
        evidence.scenarios.push(scenario);
        await send("Page.navigate", {
          url: `${fixtureURL}?docs=1&mode=held-mr&qualification=${mode === "qualified" ? "held" : "vendor"}&flow=${flow}&layout=vertical`,
        });
        await until(
          () =>
            evaluate(
              '!!document.querySelector("[data-fixture-init=ready]")||document.getElementById("root")?.dataset.fixtureInit==="ready"',
            ),
          "real RemotePrView fixture prepared",
        );
        const files = await evaluate("window.heldMrProbe.files");
        assert.equal(files.length, 20);
        await until(
          () =>
            evaluate(
              'window.heldMrProbe.reads.some(r=>r.command==="fixture_revision_diff_receipt"&&r.exactRevision===true)',
            ),
          "actual retained MR query exact revision receipt",
        );
        for (const [index, f] of files.entries()) {
          if (diagnoseFourth && index > 3) break;
          if (diagnoseFourth && index === 3) {
            diagnosisArmed = true;
            // Diagnostic read-only probe. Capture actual selected path, owner
            // and intended card geometry across the one original trusted tree
            // click and Goto code-cell click. It never focuses or scrolls.
            await evaluate(`(()=>{
              const probe=window.heldMrProbe, intended=${JSON.stringify(f.path)};
              const records=[], t0=performance.now(); let previous="", frames=0;
              const owner=()=>document.querySelector("[data-mr-review-flow][data-mr-review-scroller]");
              const pathOf=e=>e?.closest?.("[data-review-flow-path]")?.getAttribute("data-review-flow-path")??null;
              const bounds=e=>{if(!(e instanceof Element))return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,bottom:r.bottom};};
              const compact=e=>e instanceof Element?{tag:e.tagName,path:pathOf(e),treePath:e.closest?.("[data-path]")?.getAttribute("data-path")??null,row:e.closest?.("tr[data-line]")?.getAttribute("data-line")??null,focusHost:!!e.closest?.("[data-gd-diff-row-focus]"),label:e.getAttribute?.("aria-label"),rect:bounds(e),blocked:!!e.closest?.("[inert],[hidden],[aria-hidden=true],[data-flow-current=false]")}:null;
              const snap=()=>{
                const o=owner(), active=o?.querySelector("[data-flow-current=true]"), wanted=[...(o?.querySelectorAll("[data-review-flow-path]")??[])].find(n=>n.dataset.reviewFlowPath===intended);
                return {intended,current:pathOf(active),scrollTop:o?.scrollTop??null,owner:bounds(o),activeCard:bounds(active),intendedCard:bounds(wanted),header:bounds(active?.querySelector("[data-review-file-header]")),intendedHeader:bounds(wanted?.querySelector("[data-review-file-header]")),intendedHost:bounds(wanted?.querySelector("[data-gd-diff-row-focus]")),focus:compact(document.activeElement),gotoReady:document.querySelector("[data-goto-ready]")?.getAttribute("data-goto-ready"),dialog:!!document.querySelector("[role=dialog]")};
              };
              const push=(type,extra={},state=snap())=>{if(records.length<300)records.push({t:Math.round(performance.now()-t0),type,...state,...extra});return true;};
              probe.fourthTrace=records;probe.fourthSnapshot=snap;
              probe.fourthRecord=(type,point)=>push(type,point?{point,hit:compact(document.elementFromPoint(point.x,point.y))}:{});
              const onEvent=e=>{if(records.length>=300)return;const point=Number.isFinite(e.clientX)&&Number.isFinite(e.clientY)?{x:e.clientX,y:e.clientY}:null;push(e.type,{trusted:e.isTrusted,target:compact(e.target),related:compact(e.relatedTarget),point,hit:point?compact(document.elementFromPoint(point.x,point.y)):null});};
              const types=["pointerdown","pointerup","click","focusin","focusout","keydown"];
              for(const type of types)document.addEventListener(type,onEvent,true);
              const mutation=new MutationObserver(list=>{for(const m of list){if(m.attributeName==="data-flow-current")push("active-card-attribute",{target:compact(m.target),previous:m.oldValue,next:m.target.getAttribute("data-flow-current")});}});
              if(owner())mutation.observe(owner(),{subtree:true,attributes:true,attributeOldValue:true,attributeFilter:["data-flow-current"]});
              const sample=()=>{const state=snap(), signature=JSON.stringify(state);if(signature!==previous){previous=signature;push("frame",{},state);}if(++frames<360&&records.length<300)requestAnimationFrame(sample);else{mutation.disconnect();for(const type of types)document.removeEventListener(type,onEvent,true);}};
              push("before-fourth-tree-click");requestAnimationFrame(sample);return true;
            })()`);
          }
          const started = performance.now();
          await select(f.path);
          if (diagnoseFourth && index === 3)
            await evaluate(
              'window.heldMrProbe.fourthRecord?.("tree-selected")??null',
            );
          if (f.count > 5000) {
            const fallback = await until(
              () =>
                evaluate(
                  `(()=>{const card=document.querySelector(${JSON.stringify(cardSelector)});if(!card||card.querySelector("[data-qualified-pair-viewport]"))return null;const text=card.textContent;if(!text.includes("Full comparison is too large"))return null;return {visibleFallback:text.includes("Showing one version at a time")?"single-source":"unavailable",virtual:false};})()`,
                ),
              "actual native source-cap fallback " + f.path,
            );
            scenario.fallbacks.push({ ...f, ...fallback });
            continue;
          }
          await visiblePhysical("new", 1, `file-${index} line-1 before`);
          if (diagnoseFourth && index === 3)
            await evaluate(
              'window.heldMrProbe.fourthRecord?.("exact-fourth-first-line")??null',
            );
          const qualified = await evaluate(
            `!!document.querySelector(${JSON.stringify(cardSelector + " [data-qualified-pair-viewport]")})`,
          );
          assert.equal(
            qualified,
            mode === "qualified",
            "real exact pair route qualified only under held permit",
          );
          await evaluate(
            "new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))",
          );
          const firstVisibleTwoRafMs = performance.now() - started;
          if (index === 0) {
            const wheelState = () =>
              evaluate(`(()=>{
              const card=document.querySelector(${JSON.stringify(cardSelector)});
              const flow=card?.closest("[data-mr-review-flow]");
              if(!flow)return null;
              const r=flow.getBoundingClientRect();
              const x=r.left+r.width*.75,y=r.top+Math.min(100,r.height*.2);
              const visible=[...card.querySelectorAll("tr.diff-line")].flatMap(row=>{
                const b=row.getBoundingClientRect();
                if(b.top<Math.max(0,r.top)||b.bottom>Math.min(innerHeight,r.bottom))return [];
                const marker=row.querySelector("[data-line-new-num]");
                const line=Number(marker?.getAttribute("data-line-new-num"));
                return Number.isSafeInteger(line)&&row.textContent.includes("file-0 line-"+line+" ")?[line]:[];
              });
              return {top:flow.scrollTop,point:{x,y},visible};
            })()`);
            const before = await wheelState();
            assert.ok(before?.visible.length);
            await send("Input.dispatchMouseEvent", {
              type: "mouseWheel",
              ...before.point,
              deltaX: 0,
              deltaY: 600,
            });
            const after = await until(async () => {
              const state = await wheelState();
              return state &&
                state.top - before.top >= 300 &&
                state.visible.length >= 2
                ? state
                : null;
            }, "real outer MR scroll with exact painted source rows");
            scenario.outerScroll = {
              from: before.top,
              to: after.top,
              exactVisibleLines: after.visible,
            };
          }
          await goto("new", f.count);
          await visiblePhysical(
            "new",
            f.count,
            `file-${index} line-${f.count} before`,
          );
          // A transient pinned last row is not final navigation proof.
          // Require it still be fully visible after the actual frame/settle
          // lifecycle; record any focus/offset drift rather than masking it.
          const finalReceipt = () =>
            evaluate(`(()=>{
            const card=document.querySelector(${JSON.stringify(cardSelector)});
            const flow=card?.closest("[data-mr-review-flow]");
            const marker=card?.querySelector(${JSON.stringify(`[data-line-new-num="${f.count}"]`)});
            const row=marker?.closest("tr"),r=row?.getBoundingClientRect(),clip=flow?.getBoundingClientRect();
            if(!row||!r||!clip||r.top<Math.max(0,clip.top)-1||r.bottom>Math.min(innerHeight,clip.bottom)+1||!row.textContent.includes(${JSON.stringify(`file-${index} line-${f.count} before`)}))return null;
            return {scrollTop:flow.scrollTop,logical:row.getAttribute("data-viewport-row"),active:document.activeElement===row,ariaLabel:row.getAttribute("aria-label"),ariaRowIndex:row.getAttribute("aria-rowindex"),ariaRowCount:row.closest("table")?.getAttribute("aria-rowcount")};
          })()`);
          const exactFocus = (receipt) => {
            if (!qualified) return true;
            const logical = Number(receipt.logical);
            const total = Number(receipt.ariaRowCount);
            return (
              receipt.active &&
              receipt.logical !== null &&
              Number.isSafeInteger(logical) &&
              logical >= 0 &&
              Number.isSafeInteger(total) &&
              logical < total &&
              receipt.ariaRowIndex === String(logical + 1) &&
              receipt.ariaLabel ===
                `After line ${f.count}, comparison row ${logical + 1} of ${total}`
            );
          };
          const settledFinal = await until(
            async () => {
              const initial = await finalReceipt();
              if (!initial || !exactFocus(initial)) return null;
              await evaluate(
                "new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))",
              );
              const after = await finalReceipt();
              return after &&
                exactFocus(after) &&
                Math.abs(after.scrollTop - initial.scrollTop) <= 2
                ? after
                : null;
            },
            "actual MR final line remains fully visible with stable scroll and exact held focus after two real frames",
            5000,
          );
          const rows = await evaluate(
            `document.querySelector(${JSON.stringify(cardSelector)})?.querySelectorAll("tr.diff-line").length`,
          );
          if (qualified)
            assert.ok(rows < 180, "active real MR card remains bounded");
          scenario.files.push({
            ...f,
            firstVisibleTwoRafMs,
            rows,
            reachedFinal: true,
            finalReceipt: settledFinal,
          });
          if (index === 0 && qualified) {
            // RemotePrView intentionally hides the standalone PrDiffSearch
            // trigger. Invoke its documented real app shortcut (Ctrl+Shift+F
            // on Linux) on the actual focused diff, not a hidden button or
            // programmatic dispatch. The live registry and trusted event
            // receipt establish the actual review action was available.
            await until(
              () =>
                evaluate(
                  `document.querySelector(${JSON.stringify(focusHostSelector)})?.contains(document.activeElement)&&document.querySelector("[data-search-mr-ready]")?.getAttribute("data-search-mr-ready")==="true"`,
                ),
              "actual focused MR search action available",
            );
            const priorSearchKeys = await evaluate(
              "window.heldPairProbe.searchKeys.length",
            );
            await key("F", "KeyF", 10);
            const searchKey = await until(
              () =>
                evaluate(
                  `(()=>{const entry=window.heldPairProbe.searchKeys[${priorSearchKeys}];return entry?.trusted&&entry.consumed&&entry.inDiff&&entry.inReview?entry:null;})()`,
                ),
              "actual trusted Ctrl+Shift+F consumed by selected MR owner",
            );
            scenario.searchKey = searchKey;
            await until(
              () =>
                evaluate(
                  'document.querySelector("[role=dialog]")?.textContent?.includes("Search MR changes")',
                ),
              "actual Search MR changes dialog title",
            );
            const searchInput =
              'input[type="search"][aria-label="Search MR changes"]';
            await click(searchInput);
            await key("a", "KeyA", 2);
            await send("Input.insertText", { text: "file-0 line-200 changed" });
            const result =
              '[aria-label^="src/held/file-00.txt, After line 200:"]';
            // Bounded read-only diagnostic: capture real scroll/marked-row
            // changes through the modal close and owner landing. No interaction
            // is synthesized by this probe; the trusted click below is unchanged.
            await evaluate(`(()=>{
              const probe=window.heldMrProbe, trace=[];
              probe.searchTrace=trace;
              let previous="", frames=0;
              const sample=()=>{
                const owner=document.querySelector("[data-mr-review-flow][data-mr-review-scroller]");
                const pane=owner?.querySelector("[data-flow-current=true]");
                const viewport=pane?.querySelector("[data-qualified-pair-viewport]");
                const marker=viewport?.closest("[data-diff-file-path]");
                const marked=viewport?.querySelector("[data-source-focus-side]");
                const active=document.activeElement;
                const state={scrollTop:owner?.scrollTop ?? null,path:pane?.getAttribute("data-review-flow-path"),markerPath:marker?.getAttribute("data-diff-file-path"),markerHead:marker?.getAttribute("data-diff-head-sha"),blocked:!!viewport?.closest("[inert],[hidden],[aria-hidden=true],[data-flow-current=false]"),marked:marked?.getAttribute("aria-label"),active:active?.getAttribute("aria-label")??active?.tagName,dialog:!!document.querySelector("[role=dialog]")};
                const next=JSON.stringify(state);
                if(next!==previous&&trace.length<80){trace.push(state);previous=next;}
                if(++frames<300)requestAnimationFrame(sample);
              };
              sample();return true;
            })()`);
            await click(result);
            await visiblePhysical("new", 200, "file-0 line-200 changed");
            scenario.searchTrace = await evaluate(
              "window.heldMrProbe.searchTrace",
            );
            scenario.findExact = true;
            // Real qualified physical selection with existing clipboard owner;
            // window records trusted copy data only, no OS clipboard access.
            await goto("new", 200);
            const marker = (line) =>
              `${cardSelector} [data-line-new-num="${line}"]`;
            await click(marker(199));
            await click(marker(201), 8);
            await key("c", "KeyC", 2);
            const copied = await until(
              () => evaluate("window.heldMrProbe.copies.at(-1)"),
              "actual real MR clipboard receipt",
            );
            assert.equal(copied.trusted, true);
            assert.equal(copied.consumed, true);
            assert.equal(
              copied.text,
              "file-0 line-199 before\nfile-0 line-200 changed\nfile-0 line-201 before\n",
            );
            scenario.copyExact = copied;
          }
        }
        if (diagnoseFourth) {
          scenario.fourthTrace = await evaluate(
            "window.heldMrProbe.fourthTrace",
          );
          scenario.fourthLast = await evaluate(
            "window.heldMrProbe.fourthSnapshot?.()",
          );
          scenario.reads = await evaluate("window.heldMrProbe.reads");
          assert.equal(scenario.files.length, 4);
          assert.ok(
            !scenario.reads.some(({ command }) =>
              /(?:thread_(?:create|reply|resolve)|review_(?:submit|comment)|git_apply_(?:partial|patch)|delete_review_comment|edit_review_comment)/i.test(
                command,
              ),
            ),
          );
          continue;
        }
        // Existing real MR file history, not manually updating selection.
        await mouse(await button("Back in file history"));
        await current(files[18].path);
        scenario.backExact = files[18].path;
        scenario.reads = await evaluate("window.heldMrProbe.reads");
        assert.ok(
          !scenario.reads.some(({ command }) =>
            /(?:thread_(?:create|reply|resolve)|review_(?:submit|comment)|git_apply_(?:partial|patch)|delete_review_comment|edit_review_comment)/i.test(
              command,
            ),
          ),
        );
        assert.equal(scenario.files.length, 18);
        assert.equal(scenario.fallbacks.length, 2);
      }
    }
    assert.deepEqual(failures, [], "no uncaught renderer exceptions");
    evidence.status = diagnoseFourth ? "diagnostic-complete" : "passed";
  } else {
    for (const mode of ["vendor", "qualified"]) {
      const start = performance.now();
      await open(mode, "unified");
      const scenario = {
        mode,
        layout: "unified",
        initialFixtureMs: performance.now() - start,
        files: [],
      };
      evidence.scenarios.push(scenario);
      for (let i = 0; i < 20; i++) {
        const actionPoint = await rect("#toolbar-probe");
        const began = performance.now();
        if (i !== 0) await click("#file-" + i);
        const actionBegan = performance.now();
        await mouse(actionPoint);
        await until(
          () =>
            evaluate(
              `document.querySelector("#toolbar-probe")?.textContent.trim()==="Unrelated action ${i + 1}"`,
            ),
          "trusted unrelated click persisted",
        );
        const actionMs = performance.now() - actionBegan;
        await visiblePhysical("new", 1, `file-${i} line-1 before`);
        await evaluate(
          "new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))",
        );
        const firstMs = performance.now() - began;
        assert.equal(
          await evaluate(
            '!!document.querySelector("[data-qualified-pair-viewport]")',
          ),
          mode === "qualified",
        );
        const nodes = await evaluate(
          'document.querySelectorAll("tr.diff-line").length',
        );
        if (mode === "qualified")
          assert.ok(nodes < 180, "bounded visible row window");
        const final = countFor(i);
        await goto("new", final);
        await visiblePhysical("new", final, `file-${i} line-${final} before`);
        scenario.files.push({
          file: i,
          lines: final,
          firstVisibleTwoRafMs: firstMs,
          unrelatedActionMs: actionMs,
          domRows: nodes,
          reachedFinal: true,
        });
        if (i < 19) await goto("new", 1);
      }
      const probe = await evaluate("window.heldPairProbe");
      assert.ok(
        probe.clicks.filter((c) => c.id === "toolbar-probe").length === 20,
      );
      assert.ok(
        probe.clicks.every((c) => c.trusted),
        "all recorded UI clicks are trusted Chromium input",
      );
      assert.ok(
        probe.clicks
          .filter((c) => c.id === "toolbar-probe")
          .every((c) => Number.isFinite(c.raf)),
      );
      assert.ok(
        !probe.nativeCalls.some((c) =>
          /(?:thread_(?:create|reply|resolve)|review_(?:submit|comment|draft_add)|(?:add|update|delete|remove).*draft|draft_(?:add|update|remove)|git_apply_(?:partial|patch)|edit_review_comment|delete_review_comment)/i.test(
            c,
          ),
        ),
      );
      scenario.probe = probe;
    }
    await open("qualified", "split");
    const split = { mode: "qualified", layout: "split", exactFocus: [] };
    evidence.scenarios.push(split);
    for (const [side, line] of [
      ["old", 4900],
      ["new", 5000],
    ]) {
      await goto(side, line);
      await visiblePhysical(side, line, `file-0 line-${line} before`);
      // Goto first waits for Base UI's closed dialog to release its owner,
      // then reveal scrolls/marks the source receipt and schedules real row
      // focus in another animation frame. A visible pinned row alone is not
      // proof that focus has landed. Never focus it from the harness.
      const label = `${side === "old" ? "Before" : "After"} line ${line}, comparison row ${line} of 5000`;
      const expectedMarker = `td[data-side="${side}"] span[data-line-num="${line}"]`;
      const focusReceipt = () =>
        evaluate(`(()=>{
      const row=document.activeElement;
      if(!row?.matches("tr[data-viewport-row]")||row.getAttribute("aria-label")!==${JSON.stringify(label)}||row.getAttribute("aria-rowindex")!==${JSON.stringify(String(line))}||row.dataset.viewportRow!==${JSON.stringify(String(line - 1))})return null;
      const marker=row.querySelector(${JSON.stringify(expectedMarker)});
      const content=row.querySelector(${JSON.stringify(".diff-line-" + side + "-content")});
      if(!marker||content?.textContent!==${JSON.stringify(`file-0 line-${line} before`)})return null;
      const scroller=row.closest("[data-mr-review-scroller]"),r=row.getBoundingClientRect(),clip=scroller?.getBoundingClientRect();
      if(!clip||r.top<Math.max(0,clip.top)-1||r.bottom>Math.min(innerHeight,clip.bottom)+1)return null;
      return {side:${JSON.stringify(side)},line:${line},ariaLabel:row.getAttribute("aria-label"),ariaRowIndex:Number(row.getAttribute("aria-rowindex")),logicalIndex:Number(row.dataset.viewportRow),scrollTop:scroller.scrollTop,rows:row.closest("table")?.querySelectorAll("tr[data-viewport-row]").length};
    })()`);
      const began = performance.now();
      const landed = await until(
        focusReceipt,
        `actual exact ${side} line ${line} row focus and full visibility`,
        5000,
      );
      await evaluate(
        "new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))",
      );
      const stable = await focusReceipt();
      assert.ok(
        stable,
        `actual ${side} line ${line} focus remains after two real browser frames`,
      );
      split.exactFocus.push({
        ...landed,
        settledMs: performance.now() - began,
        stableAfterTwoRaf: true,
      });
    }
    // Real accessible plus and exact shared MR ReviewComposer; no submit.
    await open("qualified", "unified");
    await goto("new", 200);
    const handoff = { mode: "qualified", layout: "unified", handoff: true };
    evidence.scenarios.push(handoff);
    await click('[data-line-new-num="199"]');
    await click('[data-line-new-num="201"]', 8);
    const start = performance.now();
    await mouse(await button("Add comment on after line 200"));
    const editor =
      'textarea[aria-label="Comment on Lines 199–201 · src/synthetic-0.txt"]';
    await until(
      () => evaluate(`!!document.querySelector(${JSON.stringify(editor)})`),
      "actual MR composer",
    );
    handoff.openMs = performance.now() - start;
    assert.equal(
      await evaluate(
        '!!document.querySelector("[data-qualified-pair-viewport]")',
      ),
      false,
    );
    await click(editor);
    await send("Input.insertText", { text: "Unsent browser draft" });
    // Keep the exact live DOM object in the browser only. Returning Window
    // from Object.assign triggers unbounded CDP by-value serialization.
    // The bounded boolean receipt establishes that the actual editor existed.
    assert.equal(
      await evaluate(
        `(()=>{const element=document.querySelector(${JSON.stringify(editor)});if(!(element instanceof HTMLTextAreaElement))return false;window.heldOriginalEditor=element;return true;})()`,
        "capture actual MR draft editor identity",
      ),
      true,
    );
    const editorState = () =>
      evaluate(`(()=>{
    const editor=document.querySelector(${JSON.stringify(editor)});
    const scroll=editor?.closest("[data-mr-review-scroller]");
    if(!editor||!scroll)return null;
    const r=scroll.getBoundingClientRect();
    const cancel=[...editor.closest("[data-diff-line-widget]")?.querySelectorAll("button")??[]].filter(b=>b.textContent?.trim()==="Cancel");
    const b=cancel.length===1?cancel[0]:null,br=b?.getBoundingClientRect();
    const x=br?br.left+br.width/2:null,y=br?br.top+br.height/2:null;
    return {same:window.heldOriginalEditor===editor,disabled:editor.disabled,value:editor.value,scrollTop:scroll.scrollTop,scrollHeight:scroll.scrollHeight,scrollClient:scroll.clientHeight,wheelPoint:{x:r.left+r.width*.75,y:r.top+Math.min(40,r.height*.1)},cancel:br?{x,y,enabled:!b.disabled,hit:!!b.contains(document.elementFromPoint(x,y)),visible:br.top>=Math.max(0,r.top)-1&&br.bottom<=Math.min(innerHeight,r.bottom)+1}:null};
  })()`);
    const origin = await editorState();
    assert.ok(origin?.same && !origin.disabled);
    assert.equal(origin.value, "Unsent browser draft");
    const wheel = async (point, deltaY) =>
      send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        ...point,
        deltaX: 0,
        deltaY,
      });
    const stableScroll = async (predicate, name) => {
      let previous = null,
        stableSince = 0;
      return until(
        async () => {
          const sample = await editorState();
          if (!sample || !predicate(sample)) {
            previous = null;
            stableSince = 0;
            return null;
          }
          const unchanged =
            previous &&
            Math.abs(sample.scrollTop - previous.scrollTop) < 0.5 &&
            (!sample.cancel ||
              !previous.cancel ||
              (Math.abs(sample.cancel.x - previous.cancel.x) < 0.5 &&
                Math.abs(sample.cancel.y - previous.cancel.y) < 0.5));
          if (!unchanged) stableSince = performance.now();
          previous = sample;
          return unchanged && performance.now() - stableSince >= 160
            ? sample
            : null;
        },
        name,
        10000,
      );
    };
    // Send the actual wheel to a visible code portion of the OUTER MR scroller,
    // not into the textarea's internal scrolling surface. Prove real movement.
    await wheel(origin.wheelPoint, 600);
    const moved = await stableScroll(
      (s) => s.scrollTop - origin.scrollTop >= 300,
      "actual outer review scrolling settles",
    );
    assert.ok(moved.same);
    assert.equal(moved.value, "Unsent browser draft");
    handoff.scrollAway = {
      from: origin.scrollTop,
      to: moved.scrollTop,
      retainedActualEditor: moved.same,
    };
    await click("#held");
    const held = await stableScroll(
      (s) => s.disabled,
      "held actual draft read-only and settled",
    );
    assert.ok(held.same);
    assert.equal(held.value, "Unsent browser draft");
    handoff.heldReadOnly = true;
    await click("#held");
    const resumed = await stableScroll(
      (s) => !s.disabled,
      "actual retained draft re-enabled and settled",
    );
    assert.ok(resumed.same);
    assert.equal(resumed.value, "Unsent browser draft");
    // Return with real user wheel input based on current actual scroll offset,
    // then require the exact scoped Cancel button to be stable and unobscured.
    // No synthetic scroll assignment, programmatic focus, click or retry.
    const returnDelta = origin.scrollTop - resumed.scrollTop;
    if (Math.abs(returnDelta) > 1) await wheel(resumed.wheelPoint, returnDelta);
    const cancelReady = await stableScroll(
      (s) =>
        s.same &&
        !s.disabled &&
        s.cancel?.enabled &&
        s.cancel.visible &&
        s.cancel.hit,
      "exact owned Cancel hit target stable after return wheel",
    );
    assert.equal(cancelReady.value, "Unsent browser draft");
    handoff.scrollReturn = {
      from: resumed.scrollTop,
      to: cancelReady.scrollTop,
      retainedActualEditor: cancelReady.same,
    };
    const pointerCount = await evaluate(
      "window.heldPairProbe.reviewPointer.length",
    );
    await mouse(cancelReady.cancel);
    // Distinguish an actual product Cancel callback failure from an input hit
    // failure. No resending at a different button/coordinate.
    const delivered = await until(
      () =>
        evaluate(`(()=>{
    const events=window.heldPairProbe.reviewPointer.slice(${pointerCount});
    const last=events.filter(e=>e.type==="click"&&e.button==="Cancel"&&e.inComposer&&e.trusted);
    return last.length===1?events:null;
  })()`),
      "trusted click delivered once to exact owned Cancel",
      5000,
    );
    handoff.cancelPointer = delivered;
    assert.ok(
      delivered.some(
        (e) =>
          e.type === "pointerdown" &&
          e.button === "Cancel" &&
          e.inComposer &&
          e.trusted,
      ),
    );
    assert.ok(
      delivered.some(
        (e) =>
          e.type === "pointerup" &&
          e.button === "Cancel" &&
          e.inComposer &&
          e.trusted,
      ),
    );
    await until(
      () =>
        evaluate(
          `!window.heldOriginalEditor?.isConnected&&!document.querySelector(${JSON.stringify(editor)})`,
        ),
      "explicit cancel",
      10000,
    );
    handoff.canceledExactEditor = true;
    const handoffProbe = await evaluate("window.heldPairProbe");
    handoff.probe = handoffProbe;
    assert.ok(
      !handoffProbe.nativeCalls.some((c) =>
        /(?:thread_(?:create|reply|resolve)|review_(?:submit|comment|draft_add)|(?:add|update|delete|remove).*draft|draft_(?:add|update|remove)|git_apply_(?:partial|patch)|edit_review_comment|delete_review_comment)/i.test(
          c,
        ),
      ),
    );
    assert.deepEqual(failures, [], "no uncaught renderer exceptions");
    evidence.status = "passed";
  }
} catch (error) {
  primaryFailure = error;
  evidence.error = String(error?.stack || error);
  // Preserve the first failure; diagnostics or teardown cannot replace it.
  try {
    if (captureFailure)
      evidence.failureState = await Promise.race([
        captureFailure(),
        sleep(3000).then(() => ({ unavailable: "diagnostic timeout" })),
      ]);
  } catch (diagnosticError) {
    evidence.failureState = { unavailable: String(diagnosticError) };
  }
  throw error;
} finally {
  const warnings = [];
  const cleanup = async (name, fn) => {
    try {
      await fn();
    } catch (error) {
      warnings.push({ step: name, error: String(error) });
    }
  };
  const groupAlive = () => {
    if (!chrome?.pid) return false;
    try {
      process.kill(-chrome.pid, 0);
      return true;
    } catch (error) {
      if (error.code === "ESRCH") return false;
      throw error;
    }
  };
  await cleanup("browser close/wait", async () => {
    if (closeBrowser && chrome?.exitCode === null) {
      // Browser.close may close the CDP socket before returning. Child
      // lifecycle, not the response message, establishes process exit.
      void closeBrowser().catch(() => undefined);
      await Promise.race([
        new Promise((resolve) => chrome.once("close", resolve)),
        sleep(4000),
      ]);
    }
    if (groupAlive()) {
      process.kill(-chrome.pid, "SIGTERM");
      await until(
        () => !groupAlive(),
        "owned browser process group exit",
        4000,
      ).catch(() => undefined);
    }
    if (groupAlive()) {
      process.kill(-chrome.pid, "SIGKILL");
      await until(() => !groupAlive(), "owned browser group killed", 4000);
    }
  });
  await cleanup("close CDP socket", async () => socket?.close());
  await cleanup("close loopback fixture server", async () => {
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
  await cleanup("remove owned temporary directory", async () =>
    rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }),
  );
  if (warnings.length) {
    evidence.cleanupWarnings = warnings;
    if (!primaryFailure) evidence.status = "cleanup-failed";
  }
  await writeFile(
    path.join(output, "held-pair-browser.json"),
    JSON.stringify(evidence, null, 2),
  ).catch((error) => {
    if (!primaryFailure) throw error;
    console.error("Unable to write evidence for primary error:", error);
  });
  if (warnings.length && !primaryFailure)
    throw new Error(
      "Owned browser cleanup failed: " + JSON.stringify(warnings),
    );
}
