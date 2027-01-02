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
import {
  captureMotion,
  contrastProbe,
  verifyGlassMove,
  verifyPopup,
} from "../glass-motion-probe.mjs";
import { neutralSurfaceProbe } from "../theme-surface-probe.mjs";
import { checkWorkspacePanelGap } from "../workspace-panel-gap-check.mjs";
import { checkWorkspaceSidebarResizeMode } from "../workspace-sidebar-resize-mode-check.mjs";
import { checkWorktreeTableScroll } from "../worktree-table-scroll-check.mjs";
import { verifyWorkLabelOverflow } from "./label-overflow.mjs";
import { verifyMyWorkQueueStyle } from "./queue-style.mjs";

// Emit only after the corresponding real Chromium assertions complete.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-desktop-layout-"));
const savedDist = process.env.GE_DESKTOP_FIXTURE_DIST;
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
  if (process.env.GE_DESKTOP_REUSE === "1") {
    assert.ok(savedDist, "GE_DESKTOP_REUSE needs GE_DESKTOP_FIXTURE_DIST");
  } else
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: true,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve("test/desktop-layout-browser/fixture.html"),
        },
      },
    });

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

  await verifyWorkLabelOverflow({ fixture, send, evaluate, until, evidence });

  // Drive the actual close-tab commands and local-checkout prompt in
  // Chromium, across all tab layouts. A synthetic MR has no checkout.
  for (const [layout, dark, width, modifiers] of [
    ["horizontal", false, 1440, 2],
    ["vertical", true, 1440, 4],
    ["compact", false, 1024, 2],
  ]) {
    const url =
      fixture +
      `?page=mywork&close-remote=1&layout=${layout}&dark=${dark ? 1 : 0}`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    const remote = `[...document.querySelectorAll("[data-work-tab]")].find(e=>e.textContent.includes("Unconnected review fixture") || e.getAttribute("aria-label")?.includes("Unconnected review fixture"))`;
    const choose = `[...document.querySelectorAll("button")].find(e=>e.textContent.trim()==="Choose local repository")`;
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && !!(${remote}) && document.querySelector("#work-tab-home")?.getAttribute("aria-selected")==="true"`,
        ),
      "unconnected MR tab and workspace",
    );
    const initialTabs = await evaluate(
      'document.querySelectorAll("[data-work-document]").length',
    );
    for (let round = 0; round < 2; round++) {
      await evaluate(`(${remote}).click()`);
      await until(
        () =>
          evaluate(
            `!!(${choose}) && document.querySelector('[data-slot="dialog-content"][data-open]')?.textContent.includes("Connect a local repository")`,
          ),
        "local-checkout prompt",
      );
      await evaluate(`(${choose}).focus()`);
      await send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: "w",
        code: "KeyW",
        modifiers,
        windowsVirtualKeyCode: 87,
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "w",
        code: "KeyW",
        modifiers,
        windowsVirtualKeyCode: 87,
      });
      await until(
        () =>
          evaluate(
            `!(${remote}) && !document.querySelector('[data-slot="dialog-content"][data-open]') && document.activeElement?.id==="work-tab-home"`,
          ),
        "remote MR closed with focus restored",
      );
      assert.equal(
        await evaluate(
          'document.querySelectorAll("[data-work-document]").length',
        ),
        initialTabs - 1,
        "only the unconnected MR closed",
      );
      if (round === 0) {
        await evaluate(
          'window.dispatchEvent(new Event("fixture-reopen-remote-mr"))',
        );
        await until(() => evaluate(`!!(${remote})`), "same MR tab reopened");
      }
    }
    evidence(
      "GE-APP-004",
      "remote-mr-keyboard-close-reopen-focus",
      `${layout}/${dark ? "dark" : "light"}`,
    );
  }

  // Watched uses the real My Work table; the Add popup never contains management rows.
  for (const [layout, dark, width] of [
    ["vertical", false, 1440],
    ["compact", true, 1024],
  ]) {
    const url =
      fixture +
      `?page=mywork&watch=1&docs=1&layout=${layout}&dark=${dark ? 1 : 0}`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    const button = (label) =>
      `[...document.querySelectorAll("button")].find(b=>(b.textContent.trim()===${JSON.stringify(label)}||b.getAttribute("aria-label")===${JSON.stringify(label)}))`;
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && !!(${button("Watch MR")})`,
        ),
      "Watch toolbar",
    );
    if (layout === "compact") {
      await evaluate(
        `(()=>{const e=document.querySelector('select[aria-label="Work queues"]');e.value="watched";e.dispatchEvent(new Event("change",{bubbles:true}));})()`,
      );
    } else await evaluate(`${button("Watch MR")}.click()`);
    await until(
      () =>
        evaluate(
          `!!document.querySelector("[data-watched-work]") && document.querySelectorAll("[data-my-work-url]").length===1 && !document.querySelector('[data-slot="dialog-content"]')`,
        ),
      "dedicated Watched list",
    );
    const saved = await evaluate(
      'document.querySelector("[data-my-work-url]").dataset.myWorkUrl',
    );
    assert.match(saved, /138$/);
    await captureMotion(
      send,
      `watched-list-${layout}-${dark ? "dark" : "light"}`,
    );
    assert.ok(
      await evaluate(
        `(()=>{const e=${button("Add Watch")};const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()`,
      ),
      "Add Watch remains reachable in compact toolbar",
    );
    await evaluate(`${button("Add Watch")}.click()`);
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[data-slot="dialog-content"][data-open]') && !!(${button("Verify link")})`,
        ),
      "Add-only popup",
    );
    assert.ok(
      await evaluate(
        `!document.querySelector('[data-slot="dialog-content"] [data-my-work-url]') && !document.querySelector('[data-slot="dialog-content"] details')`,
      ),
    );
    const candidate =
      "https://git.example.test/demo/lantern-studio/-/merge_requests/142";
    await evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-set-watch-url",{detail:${JSON.stringify(candidate)}}));${button("Paste")}.click()`,
    );
    await until(
      () =>
        evaluate(
          `document.querySelector('input[aria-label="Merge request URL"]').value===${JSON.stringify(candidate)}`,
        ),
      "validated Paste",
    );
    await evaluate(`${button("Verify link")}.click()`);
    await until(
      () => evaluate('!!document.querySelector("[data-watch-preview]")'),
      "exact preview",
    );
    assert.equal(
      await evaluate('document.querySelectorAll("[data-my-work-url]").length'),
      1,
      "verify does not save",
    );
    await captureMotion(
      send,
      `watch-add-popup-${layout}-${dark ? "dark" : "light"}`,
    );
    await until(
      () =>
        evaluate(
          `(()=>{const b=${button("Watch MR")};return b?.closest('[data-slot="dialog-content"][data-open]') && !b.disabled && b.getAttribute("aria-disabled")!=="true";})()`,
        ),
      "enabled explicit Watch action",
    );
    const watchButton = await evaluate(
      `(()=>{const b=${button("Watch MR")};const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`,
    );
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      ...watchButton,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...watchButton,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...watchButton,
    });

    await until(
      () =>
        evaluate(
          `!document.querySelector('[data-slot="dialog-content"][data-open]') && document.querySelectorAll("[data-my-work-url]").length===2`,
        ),
      "explicit watch saved",
    );
    assert.equal(
      await evaluate("document.documentElement.dataset.fixtureSavedWatchCount"),
      "2",
    );
    await send("Page.reload", {});
    await until(
      () => evaluate(`!!(${button("Watch MR")})`),
      "reloaded My Work",
    );
    if (layout === "compact") {
      await evaluate(
        `(()=>{const e=document.querySelector('select[aria-label="Work queues"]');e.value="watched";e.dispatchEvent(new Event("change",{bubbles:true}));})()`,
      );
    } else await evaluate(`${button("Watch MR")}.click()`);
    await until(
      () =>
        evaluate(
          `!!document.querySelector("[data-watched-work]") && document.querySelectorAll("[data-my-work-url]").length===2`,
        ),
      "persisted watched queue after reload",
    );
    await evaluate(`${button("Add Watch")}.click()`);
    await until(
      () => evaluate(`!!(${button("Verify link")})`),
      "duplicate Add popup",
    );
    await evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-set-watch-url",{detail:${JSON.stringify(candidate)}}));${button("Paste")}.click()`,
    );
    await until(
      () =>
        evaluate(
          `document.querySelector('input[aria-label="Merge request URL"]').value===${JSON.stringify(candidate)}`,
        ),
      "duplicate paste",
    );
    await evaluate(`${button("Verify link")}.click()`);
    await until(
      () =>
        evaluate(
          `!!document.querySelector("[data-watch-preview]") && ${button("Watch MR")}.getAttribute("aria-disabled")==="true"`,
        ),
      "duplicate cannot Watch",
    );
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
          `!document.querySelector('[data-slot="dialog-content"][data-open]')`,
        ),
      "duplicate dismiss",
    );
    assert.equal(
      await evaluate('document.querySelectorAll("[data-my-work-url]").length'),
      2,
    );
    assert.equal(
      await evaluate("document.documentElement.dataset.fixtureWatchWrites"),
      undefined,
      "reload + duplicate did not write",
    );
    await evaluate('document.querySelector("[data-work-filter]").focus()');
    await send("Input.insertText", { text: "Improve navigation" });
    await until(
      () =>
        evaluate(
          `document.querySelectorAll("[data-my-work-url]").length===1 && document.querySelector("[data-my-work-url]").dataset.myWorkUrl===${JSON.stringify(candidate)}`,
        ),
      "filtered watched request",
    );
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: "ArrowDown",
      code: "ArrowDown",
      windowsVirtualKeyCode: 40,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "ArrowDown",
      code: "ArrowDown",
      windowsVirtualKeyCode: 40,
    });
    await until(
      () =>
        evaluate(
          `!!(${button("Stop watching")})&&! ${button("Stop watching")}.disabled`,
        ),
      "selected watch removable",
    );
    await evaluate(`${button("Stop watching")}.click()`);
    await until(
      () =>
        evaluate(
          'document.documentElement.dataset.fixtureSavedWatchCount==="1"',
        ),
      "unwatch saved immediately",
    );
    await evaluate('document.querySelector("[data-work-filter]").select()');
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: "Backspace",
      code: "Backspace",
      windowsVirtualKeyCode: 8,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Backspace",
      code: "Backspace",
      windowsVirtualKeyCode: 8,
    });
    await until(
      () =>
        evaluate(
          'document.querySelectorAll("[data-my-work-url]").length===1&&document.querySelector("[data-my-work-url]").dataset.myWorkUrl.endsWith("/138")',
        ),
      "unwatch removes only selected MR",
    );
    // Exercise the actual clipboard focus hook in the same fixture. It must
    // offer the same Add popup for a verified nonparticipant MR only.
    const qualifying =
      "https://git.example.test/demo/lighthouse-api/-/merge_requests/96";
    await evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-clipboard-watch",{detail:{url:${JSON.stringify(qualifying)},participant:false}}))`,
    );
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[data-slot="dialog-content"][data-open] [data-watch-preview]') && document.querySelector('[data-slot="dialog-content"] input').value===${JSON.stringify(qualifying)}`,
        ),
      "clipboard prefilled Add Watch popup",
      30000,
    );
    await captureMotion(
      send,
      `watch-clipboard-popup-${layout}-${dark ? "dark" : "light"}`,
    );
    await evaluate(`${button("Not now")}.click()`);
    await until(
      () =>
        evaluate(
          `!document.querySelector('[data-slot="dialog-content"][data-open]')`,
        ),
      "decline clipboard Watch",
    );
    await evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-clipboard-watch",{detail:{url:${JSON.stringify(qualifying)},participant:false}}))`,
    );
    await delay(350);
    assert.ok(
      await evaluate(
        `!document.querySelector('[data-slot="dialog-content"][data-open]')`,
      ),
      "no repeated unchanged proposal",
    );
    assert.equal(
      await evaluate("document.documentElement.dataset.fixtureSavedWatchCount"),
      "1",
      "Not now never writes",
    );
    const participating =
      "https://git.example.test/demo/lighthouse-api/-/merge_requests/104";
    await evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-clipboard-watch",{detail:{url:${JSON.stringify(participating)},participant:true}}))`,
    );
    await delay(350);
    assert.ok(
      await evaluate(
        `!document.querySelector('[data-slot="dialog-content"][data-open]')`,
      ),
      "participating MR does not prompt",
    );
    const another =
      "https://git.example.test/demo/paper-components/-/merge_requests/31";
    await evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-clipboard-watch",{detail:{url:${JSON.stringify(another)},participant:false}}))`,
    );
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[data-slot="dialog-content"][data-open] [data-watch-preview]') && document.querySelector('[data-slot="dialog-content"] input').value===${JSON.stringify(another)}`,
        ),
      "another qualifying clipboard popup",
    );
    await evaluate(
      `document.querySelector('[data-slot="dialog-content"] [data-slot="dialog-close"]').click()`,
    );
    await until(
      () =>
        evaluate(
          `!document.querySelector('[data-slot="dialog-content"][data-open]')`,
        ),
      "close Add Watch without saving",
    );
    assert.equal(
      await evaluate("document.documentElement.dataset.fixtureSavedWatchCount"),
      "1",
    );
    evidence(
      "GE-MY-005",
      "watch-add-filter-reload-remove",
      layout + "/" + (dark ? "dark" : "light"),
    );
    evidence(
      "GE-MY-006",
      "clipboard-qualifying-decline-duplicate-participant",
      layout + "/" + (dark ? "dark" : "light"),
    );
    console.log("Watched queue and clipboard popup " + layout + " passed");
  }

  // Motion uses the same real workspace tab controls in all three layouts.
  for (const [layout, dark, width, reduced] of [
    ["horizontal", false, 1440, false],
    ["vertical", false, 1440, false],
    ["compact", true, 1024, false],
    ["vertical", true, 1440, false],
    ["compact", false, 1024, true],
  ]) {
    const url =
      fixture + `?page=mywork&motion=1&layout=${layout}&dark=${dark ? 1 : 0}`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Emulation.setEmulatedMedia", {
      features: [
        {
          name: "prefers-reduced-motion",
          value: reduced ? "reduce" : "no-preference",
        },
        {
          name: "prefers-reduced-transparency",
          value: reduced ? "reduce" : "no-preference",
        },
      ],
    });
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[data-glass-group="workspace"][data-glass-ready]') && !!document.querySelector("[data-my-work-url]")`,
        ),
      "workspace motion start",
    );
    const geometry = () =>
      evaluate(
        '(()=>{const e=document.querySelector(".gd-desktop-content");const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()',
      );
    const before = await geometry();
    const workFilter =
      'input[placeholder="Filter by title, repository, or number"]';
    await evaluate(
      `document.querySelector(${JSON.stringify(workFilter)}).focus()`,
    );
    await send("Input.insertText", { text: "lantern" });
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(workFilter)}).value==="lantern"`,
        ),
      "typed Work filter",
    );

    await verifyGlassMove({
      evaluate,
      send,
      until,
      group: "workspace",
      selector: "#work-tab-repositories",
      active: '[data-work-tab][aria-selected="true"]',
      target: "#work-tab-repositories",
      name: `workspace-${layout}-${dark ? "dark" : "light"}-${reduced ? "reduced" : "motion"}`,
      reduced,
    });
    assert.deepEqual(await geometry(), before);
    await until(
      () => evaluate('!!document.querySelector(".repositories-group")'),
      "repositories route",
    );
    // Actual pointer/click action opens anchored Activity. During animation,
    // screen text remains untransformed and the popup is on screen.
    await evaluate('document.querySelector("[data-global-activity]").click()');
    await until(
      () => evaluate('!!document.querySelector(".ge-global-activity-popover")'),
      "glass popover",
    );
    await verifyPopup({
      evaluate,
      send,
      until,
      selector: ".ge-global-activity-popover",
      name: `activity-${layout}-${dark ? "dark" : "light"}-${reduced ? "reduced" : "motion"}`,
      reduced,
    });
    if (reduced) {
      const fallback = await evaluate(
        `(()=>{const e=document.querySelector(".ge-global-activity-popover");const s=getComputedStyle(e);const c=document.createElement("canvas").getContext("2d");c.fillStyle=s.backgroundColor;c.fillRect(0,0,1,1);return {requested:matchMedia("(prefers-reduced-transparency: reduce)").matches,blur:s.backdropFilter,alpha:c.getImageData(0,0,1,1).data[3]};})()`,
      );
      if (fallback.requested) {
        assert.equal(fallback.blur, "none");
        assert.equal(fallback.alpha, 255);
      }
    }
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
      () => evaluate('!document.querySelector(".ge-global-activity-popover")'),
      "popover closes",
    );
    const more = 'button[aria-label="More repository actions"]';
    // Physical pointer down on the actual toolbar button; its target remains
    // the same dimensions while inset glass feedback paints.
    const trigger = await evaluate(
      `(()=>{const e=document.querySelector(${JSON.stringify(more)});const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()`,
    );
    await until(
      () =>
        evaluate(
          `(()=>{const e=document.querySelector(${JSON.stringify(more)});const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()`,
        ),
      "dropdown trigger hit target",
    );
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: trigger.x + trigger.w / 2,
      y: trigger.y + trigger.h / 2,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      x: trigger.x + trigger.w / 2,
      y: trigger.y + trigger.h / 2,
      clickCount: 1,
    });
    const pressed = await evaluate(
      `(()=>{const e=document.querySelector(${JSON.stringify(more)});const r=e.getBoundingClientRect();const s=getComputedStyle(e);return {rect:{x:r.x,y:r.y,w:r.width,h:r.height},transform:s.transform,scale:s.scale,active:e.matches(":active")};})()`,
    );
    assert.deepEqual(pressed.rect, trigger);
    // Base UI opens a menu on pointer-down on some platforms. Its trigger
    // can release :active immediately when focus moves into the list.
    assert.ok(
      pressed.active ||
        (await evaluate(
          `document.querySelector(${JSON.stringify(more)})?.getAttribute("aria-expanded")==="true"`,
        )),
    );
    assert.equal(pressed.transform, "none");
    assert.equal(pressed.scale, "none");
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      x: trigger.x + trigger.w / 2,
      y: trigger.y + trigger.h / 2,
      clickCount: 1,
    });
    await verifyPopup({
      evaluate,
      send,
      until,
      selector: '[data-slot="dropdown-menu-content"]',
      name: `dropdown-${layout}-${dark ? "dark" : "light"}-${reduced ? "reduced" : "motion"}`,
      reduced,
    });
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
          `!document.querySelector('[data-slot="dropdown-menu-content"]')`,
        ),
      "dropdown dismiss",
    );
    await verifyGlassMove({
      evaluate,
      send,
      until,
      group: "workspace",
      selector: "#work-tab-home",
      active: '[data-work-tab][aria-selected="true"]',
      target: "#work-tab-home",
      name: `workspace-return-${layout}-${dark ? "dark" : "light"}-${reduced ? "reduced" : "motion"}`,
      reduced,
    });
    assert.deepEqual(await geometry(), before);
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(workFilter)})?.value==="lantern"`,
        ),
      "retained Work filter after page switch",
    );
    // Ordered keyboard selection retargets the same glass layer even during a
    // previous transition. No extra active tab or outgoing screen remains.
    const key = layout === "horizontal" ? "ArrowRight" : "ArrowDown";
    const back = layout === "horizontal" ? "ArrowLeft" : "ArrowUp";
    await evaluate('document.querySelector("#work-tab-home").focus()');
    // Vertical keyboard focus deliberately opens the Work queues flyout.
    // Its ArrowDown is menu navigation until Escape dismisses it, so test
    // the toolbar's own glass selection after closing the flyout normally.
    if (layout !== "horizontal") {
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
            `!document.querySelector('[role="menu"][aria-label="Work queues"]')`,
          ),
        "dismiss keyboard queue flyout",
      );
    }
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key,
      code: key,
      windowsVirtualKeyCode: layout === "horizontal" ? 39 : 40,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code: key,
      windowsVirtualKeyCode: layout === "horizontal" ? 39 : 40,
    });
    await until(
      () =>
        evaluate(
          'document.querySelector("#work-tab-repositories")?.getAttribute("aria-selected")==="true"',
        ),
      "keyboard active repository",
    );
    // Repositories intentionally autofocuses its search field on navigation;
    // return focus to the tablist before testing its keyboard navigation.
    await evaluate('document.querySelector("#work-tab-repositories").focus()');
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: back,
      code: back,
      windowsVirtualKeyCode: layout === "horizontal" ? 37 : 38,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: back,
      code: back,
      windowsVirtualKeyCode: layout === "horizontal" ? 37 : 38,
    });
    await until(
      () =>
        evaluate(
          'document.querySelector("#work-tab-home")?.getAttribute("aria-selected")==="true" && document.querySelectorAll("[data-glass-group=workspace] [aria-selected=true][data-work-tab]").length===1',
        ),
      "rapid keyboard return",
    );
    assert.deepEqual(await geometry(), before);
  }
  await send("Emulation.setEmulatedMedia", { features: [] });
  // Record the real navigation transactions without replacing or skipping
  // their animation. The DOM may contain the new screen while Chrome is still
  // compositing the outgoing snapshot, so a target selector alone is unsafe.
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const stats = { started: 0, pending: 0 };
      window.__geFixtureTransitions = stats;
      if (!document.startViewTransition) return;
      const native = document.startViewTransition;
      document.startViewTransition = function (...args) {
        const transition = Reflect.apply(native, this, args);
        stats.started++;
        stats.pending++;
        const done = () => { stats.pending--; };
        transition.finished.then(done, done);
        return transition;
      };
    })()`,
  });
  const compositorState = `(() => {
    const root = document.documentElement;
    const active = CSS.supports("selector(:active-view-transition)") && root.matches(":active-view-transition");
    const previous = active ? getComputedStyle(root, "::view-transition-old(root)") : null;
    const incoming = active ? getComputedStyle(root, "::view-transition-new(root)") : null;
    // Only the visible compositor matters. Rapid pre-mount store navigation
    // may leave a skipped transaction's finished promise pending on Chrome;
    // treat it as diagnostic, not as evidence of overlapping painted content.
    const snapshotSafe = !active || (previous?.display === "none" && incoming?.animationName === "none" && incoming?.opacity === "1");
    const visible = element => {
      if (!(element instanceof Element) || !element.isConnected) return false;
      const r = element.getBoundingClientRect(), style = getComputedStyle(element);
      return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.x < innerWidth && r.y < innerHeight && style.visibility !== "hidden" && style.display !== "none" && style.opacity !== "0" && !element.closest('[hidden],[inert],[aria-hidden="true"]');
    };
    const finite = document.getAnimations().filter(animation => {
      const effect = animation.effect;
      if (!effect || !Number.isFinite(effect.getComputedTiming().endTime) || animation.playState !== "running") return false;
      const element = effect.target;
      const pseudo = effect.pseudoElement;
      if (pseudo?.includes("view-transition")) return !snapshotSafe;
      // A delay/pending animation has not painted any progress; the consecutive
      // rendering opportunities below still detect it when it starts painting.
      return visible(element) && effect.getComputedTiming().progress !== null;
    }).map(animation => animation.animationName || animation.transitionProperty || animation.id || "animation");
    // Require the actual visible document geometry and text to be unchanged
    // across rendered frames. The signature contains only synthetic fixture
    // data and is not emitted into logs; the short hash detects stale swaps.
    const bounds = [...document.querySelectorAll(".gd-desktop-content, .work-vertical-tabs, button, input, select, textarea, h1, h2")].filter(visible).map(e => {
      const r = e.getBoundingClientRect();
      return [r.x,r.y,r.width,r.height].map(n=>Math.round(n*10)).join(",");
    }).join(";");
    let hash = 0;
    for (const char of document.body.innerText) hash = Math.imul(31, hash) + char.charCodeAt(0) | 0;
    return { ...window.__geFixtureTransitions, active, snapshotSafe, oldDisplay:previous?.display ?? null, newAnimation:incoming?.animationName ?? null, finite, signature:hash + ":" + bounds };
  })()`;
  async function waitForCompositor(surface) {
    const first = await evaluate(compositorState);
    let last = first;
    const brief = ({ signature, ...state }) => ({
      ...state,
      signatureLength: signature.length,
    });
    let settled;
    try {
      settled = await until(async () => {
        const frames = await evaluate(`(async () => {
          await new Promise(resolve => requestAnimationFrame(resolve));
          const a = ${compositorState};
          await new Promise(resolve => requestAnimationFrame(resolve));
          return [a, ${compositorState}];
        })()`);
        const [a, b] = frames;
        last = b;
        return (
          a.snapshotSafe &&
          b.snapshotSafe &&
          a.finite.length === 0 &&
          b.finite.length === 0 &&
          a.signature === b.signature &&
          b
        );
      }, `${surface} compositor idle`);
    } catch (error) {
      throw new Error(
        `${surface} did not settle: ${JSON.stringify(brief(last))}`,
        { cause: error },
      );
    }
    assert.ok(settled.snapshotSafe, JSON.stringify(brief(settled)));
    assert.deepEqual(settled.finite, []);
    console.log(
      `${surface}: navigation compositor ${JSON.stringify(brief(first))} -> ${JSON.stringify(brief(settled))}`,
    );
  }

  const captureDir = process.env.GE_DESKTOP_CAPTURE_DIR;
  if (captureDir) await mkdir(captureDir, { recursive: true });
  // Repositories Folder Grid is the real local repo library, with 24 known
  // synthetic checkout records in four actual parent groups.
  for (const [layout, dark, width, palette] of [
    ["vertical", false, 1440],
    ["vertical", true, 1440],
    ["compact", false, 1440],
    ["compact", true, 1440],
    ["horizontal", false, 1440],
    ["compact", false, 640],
    ["compact", false, 410],
    ["compact", false, 1440, "light-white"],
    ["compact", true, 1440, "rose-dark"],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const url =
      fixture +
      `?page=repositories&layout=${layout}&dark=${dark ? 1 : 0}&folder-grid=1` +
      (palette ? `&palette=${palette}` : "");
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          'document.querySelectorAll(".repositories-grid-card").length===24',
        ),
      "24 Folder Grid cards",
    );
    await waitForCompositor("Folder Grid " + layout);
    if (palette === "light-white") {
      // Frozen legacy URL variant stays a read-compatibility check; the actual
      // applied palette must be the corresponding current built-in.
      assert.equal(
        await evaluate("document.documentElement.dataset.theme"),
        "light",
      );
      assert.equal(
        await evaluate(
          'document.documentElement.hasAttribute("data-white-workspace")',
        ),
        false,
      );
    }
    const geometry = await evaluate(
      `(()=>{const rows=[...document.querySelectorAll(".repositories-grid-card")], group=rows[0].parentElement;return{columns:getComputedStyle(group).gridTemplateColumns.split(" ").length, distinct:new Set(rows.map(r=>r.dataset.repoPath)).size, current:document.querySelectorAll(".repositories-grid-card .repositories-current:not(.repositories-review-default)").length, colors:new Set(rows.map(r=>r.querySelector("[data-repo-color]")?.dataset.repoColor)).size, overflow:group.scrollWidth>group.clientWidth+1};})()`,
    );
    const pinned = await evaluate(
      `(()=>{const group=document.querySelector('[data-pinned-group="true"]'), list=document.querySelector("#repo-list-listbox");return{top:list.firstElementChild===group, cards:group?.querySelectorAll("[data-repo-path]").length, filter:!!document.querySelector('[aria-label="Repository scope"]'), status:group?.innerText.includes("AI editing"), total:document.querySelectorAll("[data-repo-path]").length};})()`,
    );
    assert.equal(pinned.top, true);
    assert.equal(pinned.cards, 4);
    assert.equal(pinned.filter, false);
    assert.equal(pinned.total, 24);
    assert.equal(pinned.status, true);
    assert.equal(geometry.distinct, 24);
    assert.equal(geometry.current, 0);
    assert.ok(geometry.colors > 3);
    assert.equal(geometry.overflow, false);
    if (width === 1440) assert.equal(geometry.columns, 3);
    else if (width === 640) assert.equal(geometry.columns, 2);
    else assert.equal(geometry.columns, 1);
    if (captureDir) {
      const image = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(
          captureDir,
          palette
            ? `repositories-grid-${layout}-${palette}.png`
            : `repositories-grid-${layout}-${dark ? "dark" : "light"}-${width}.png`,
        ),
        Buffer.from(image.data, "base64"),
      );
    }
    if (layout === "compact" && dark && width === 1440 && !palette) {
      await evaluate('document.querySelector("[aria-label=List]").click()');
      await until(
        () =>
          evaluate(
            `document.querySelectorAll('[data-pinned-group] [data-repo-path]').length===4`,
          ),
        "dark List pinned group",
      );
      await waitForCompositor("Dark List Pinned");
      if (captureDir) {
        const image = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(
          path.join(captureDir, "repositories-pinned-list-dark.png"),
          Buffer.from(image.data, "base64"),
        );
      }
      await evaluate('document.querySelector("[aria-label=Grid]").click()');
      await until(
        () =>
          evaluate(
            'document.querySelectorAll(".repositories-grid-card").length===24',
          ),
        "restore Grid dark",
      );
    }
    if (layout === "vertical" && !dark) {
      await evaluate(
        `document.querySelector(".repositories-grid-card [role=option]").focus()`,
      );
      const firstPath = await evaluate(
        `document.activeElement.closest("[data-repo-path]").dataset.repoPath`,
      );
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "ArrowRight",
        code: "ArrowRight",
        windowsVirtualKeyCode: 39,
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "ArrowRight",
        code: "ArrowRight",
        windowsVirtualKeyCode: 39,
      });
      assert.notEqual(
        await evaluate(
          `document.activeElement.closest("[data-repo-path]").dataset.repoPath`,
        ),
        firstPath,
      );
      const prior = await evaluate(
        `document.activeElement.getBoundingClientRect().top`,
      );
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "ArrowDown",
        code: "ArrowDown",
        windowsVirtualKeyCode: 40,
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "ArrowDown",
        code: "ArrowDown",
        windowsVirtualKeyCode: 40,
      });
      assert.ok(
        (await evaluate(`document.activeElement.getBoundingClientRect().top`)) >
          prior,
      );
      const first = await evaluate(
        `(()=>{document.activeElement.blur();const card=document.querySelector('[data-repo-path="/Demo/Juniper/lantern-studio"]'); card.scrollIntoView({block:"nearest"}); const r=card.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`,
      );
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...first });
      await until(
        () =>
          evaluate(
            `Number(getComputedStyle(document.querySelector('[data-repo-path="/Demo/Juniper/lantern-studio"] .repositories-grid-menu')).opacity)===1`,
          ),
        "hover ellipsis",
      );
      const menuCard = await evaluate(
        `(()=>{const b=document.querySelector('[data-repo-path="/Demo/Juniper/lantern-studio"] .repositories-grid-menu'), r=b.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`,
      );
      await send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        button: "left",
        clickCount: 1,
        ...menuCard,
      });
      await send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        button: "left",
        clickCount: 1,
        ...menuCard,
      });
      await until(
        () =>
          evaluate(
            '!!document.querySelector("[role=menu]") && document.querySelector("[role=menu]").innerText.includes("Copy repo path") && document.querySelector("[role=menu]").innerText.includes("feat/sample-navigation")',
          ),
        "shared Grid actions",
      );
      if (captureDir) {
        const image = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(
          path.join(captureDir, "repositories-grid-menu.png"),
          Buffer.from(image.data, "base64"),
        );
      }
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
        () => evaluate('!document.querySelector("[role=menu]")'),
        "closed menu",
      );
      await evaluate(
        `document.querySelector('[data-pinned-group] button').click()`,
      );
      await until(
        () =>
          evaluate(
            'document.querySelectorAll(".repositories-grid-card").length===20',
          ),
        "fold only Pinned",
      );
      await evaluate('document.querySelector("[aria-label=List]").click()');
      await until(
        () =>
          evaluate(
            `document.querySelector('[data-pinned-group] button').getAttribute("aria-expanded")==="false" && !document.querySelector('[data-pinned-group] [data-repo-path]')`,
          ),
        "shared List fold",
      );
      await evaluate(
        `document.querySelector('[data-pinned-group] button').click()`,
      );
      await until(
        () =>
          evaluate(
            `document.querySelectorAll('[data-pinned-group] [data-repo-path]').length===4`,
          ),
        "List pinned expanded",
      );
      assert.equal(
        await evaluate(
          `document.querySelector("#repo-list-listbox").firstElementChild.dataset.pinnedGroup`,
        ),
        "true",
      );
      assert.equal(
        await evaluate(
          `new Set([...document.querySelectorAll("#repo-list-listbox [data-repo-path]")].map(r=>r.dataset.repoPath)).size`,
        ),
        24,
      );
      if (captureDir) {
        const image = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(
          path.join(captureDir, "repositories-pinned-list-light.png"),
          Buffer.from(image.data, "base64"),
        );
      }
      await evaluate(
        `document.querySelector('[data-pinned-group] button').click()`,
      );
      await send("Page.navigate", { url: url + "&pinned-reload=1" });
      await until(
        () =>
          evaluate(
            `document.querySelector('[data-pinned-group] button')?.getAttribute("aria-expanded")==="false"`,
          ),
        "persist Pinned fold across reload",
      );
      await evaluate('document.querySelector("[aria-label=Grid]").click()');
      await until(
        () =>
          evaluate(
            `document.querySelectorAll(".repositories-grid-card").length===20`,
          ),
        "shared Grid fold",
      );
      await evaluate(
        `document.querySelector('[data-pinned-group] button').click()`,
      );
      await until(
        () =>
          evaluate(
            `document.querySelectorAll(".repositories-grid-card").length===24`,
          ),
        "restore Pinned",
      );
      await evaluate(
        `document.querySelector('[aria-label="Collapse all folders"]').click()`,
      );
      await until(
        () =>
          evaluate(
            'document.querySelectorAll(".repositories-grid-card").length===0',
          ),
        "collapse all",
      );
      await evaluate(
        `document.querySelector('[aria-label="Expand all folders"]').click()`,
      );
      await until(
        () =>
          evaluate(
            'document.querySelectorAll(".repositories-grid-card").length===24',
          ),
        "expand all",
      );
      await evaluate('document.querySelector("[aria-label=List]").click()');
      await until(
        () =>
          evaluate(
            'document.querySelectorAll(".repositories-grid-card").length===0 && !!document.querySelector(".repositories-table-heading")',
          ),
        "List preference",
      );
      await send("Page.navigate", { url: url + "&reload=yes" });
      await until(
        () =>
          evaluate('!!document.querySelector(".repositories-table-heading")'),
        "persist List on reload",
      );
      await evaluate('document.querySelector("[aria-label=Grid]").click()');
      await until(
        () =>
          evaluate(
            'document.querySelectorAll(".repositories-grid-card").length===24',
          ),
        "restore Grid",
      );
      evidence("GE-REP-003", "remember-grid-list-on-reload", "vertical/light");
      evidence(
        "GE-REP-004",
        "pinned-fold-grid-list-reload-all",
        "vertical/light",
      );
      evidence("GE-REP-005", "spatial-focus-hover-menu", "vertical/light");
    }
    evidence(
      "GE-REP-003",
      "responsive-grid-no-current-badge",
      layout + "/" + (palette ?? (dark ? "dark" : "light")) + "/" + width,
    );
  }
  // Real pin/unpin via shared repository actions in Grid/List.
  // Only the native settings store is replaced by an isolated persistent
  // per-tab fixture; observe saved settings as well as the UI.
  {
    const url =
      fixture +
      "?page=repositories&layout=vertical&dark=0&folder-grid=1&pin-demo=1";
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          'document.querySelectorAll(".repositories-grid-card").length===24',
        ),
      "pin fixture Grid",
    );
    const target = "/Demo/Juniper/lighthouse-api";
    const pinState = (count, pinned) =>
      evaluate(
        '(()=>{const list=document.querySelector("#repo-list-listbox");if(!list)return false;const rows=[...list.querySelectorAll("[data-repo-path]")], matches=rows.filter(r=>r.dataset.repoPath===' +
          JSON.stringify(target) +
          '), group=list.querySelector("[data-pinned-group]");return rows.length===24 && new Set(rows.map(r=>r.dataset.repoPath)).size===24 && matches.length===1 && list.firstElementChild===group && group.querySelectorAll("[data-repo-path]").length===' +
          count +
          ' && Boolean(matches[0].closest("[data-pinned-group]"))===' +
          pinned +
          ";})()",
      );
    const savedState = (count, pinned) =>
      evaluate(
        '(()=>{const settings=JSON.parse(sessionStorage.getItem("fixture-repo-pin-settings-v1")||"null"), rows=settings?.recentRepos;return rows?.length===24 && new Set(rows.map(r=>r.path)).size===24 && rows.filter(r=>r.pinned===true).length===' +
          count +
          " && Boolean(rows.find(r=>r.path===" +
          JSON.stringify(target) +
          ")?.pinned)===" +
          pinned +
          ";})()",
      );
    async function choosePin(label) {
      const rect = await evaluate(
        '(()=>{const card=[...document.querySelectorAll("[data-repo-path]")].find(r=>r.dataset.repoPath===' +
          JSON.stringify(target) +
          ');const b=[...card.querySelectorAll("button")].find(n=>n.getAttribute("aria-label")==="Actions for lighthouse-api");b.scrollIntoView({block:"nearest"});const r=b.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()',
      );
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...rect });
      await send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        button: "left",
        clickCount: 1,
        ...rect,
      });
      await send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        button: "left",
        clickCount: 1,
        ...rect,
      });
      await until(
        () =>
          evaluate(
            '[...document.querySelectorAll("[role=menuitem]")].some(n=>n.innerText.trim()===' +
              JSON.stringify(label) +
              ")",
          ),
        label,
      );
      await evaluate(
        '[...document.querySelectorAll("[role=menuitem]")].find(n=>n.innerText.trim()===' +
          JSON.stringify(label) +
          ").click()",
      );
      await until(
        () => evaluate('!document.querySelector("[role=menu]")'),
        "pin action menu closed",
      );
    }
    assert.equal(await pinState(4, false), true);
    await choosePin("Pin repository");
    await until(() => pinState(5, true), "pin unique at top");
    await until(() => savedState(5, true), "pin persisted settings");
    await send("Page.navigate", { url: url + "&pin-reload=1" });
    await until(() => pinState(5, true), "pin restored after reload");
    await evaluate('document.querySelector("[aria-label=List]").click()');
    await until(
      () => evaluate('!!document.querySelector(".repositories-table-heading")'),
      "pin in List",
    );
    assert.equal(await pinState(5, true), true);
    await choosePin("Unpin repository");
    await until(() => pinState(4, false), "unpin unique in original group");
    await until(() => savedState(4, false), "unpin persisted settings");
    await send("Page.navigate", { url: url + "&pin-reload=2" });
    await until(() => pinState(4, false), "unpin restored after reload");
    await evaluate('document.querySelector("[aria-label=Grid]").click()');
    await until(
      () =>
        evaluate(
          'document.querySelectorAll(".repositories-grid-card").length===24',
        ),
      "restore Grid after unpin",
    );
    assert.equal(await pinState(4, false), true);
    evidence(
      "GE-REP-004",
      "actual-pin-unpin-settings-reload-grid-list",
      "vertical/light",
    );
  }
  // Real RepoList navigation, including the remembered linked checkout,
  // the Shift+Enter main escape and the right-click menu main action.
  // Assert both actual store landing and actual selected WorkDocumentBar tab.
  for (const action of [
    "enter-linked",
    "shift-enter-main",
    "context-menu-main",
  ]) {
    const url =
      fixture +
      "?page=repositories&layout=vertical&dark=0&folder-grid=1&repo-nav-demo=1&action=" +
      action;
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    const main = "/Demo/Juniper/lantern-studio",
      linked = main + "/.worktrees/nav",
      prior = "/Demo/Juniper/lighthouse-api";
    const locator =
      '[data-repo-path="/Demo/Juniper/lantern-studio"] [role=option]';
    await until(
      () =>
        evaluate(
          "(()=>{const row=document.querySelector(" +
            JSON.stringify(locator) +
            ');if(!row)return false;const hint=document.getElementById(row.getAttribute("aria-describedby"));return !!hint && hint.textContent.includes("opens the main workspace") && row.querySelector(".repositories-branch")?.title.includes("Opens in worktree nav");})()',
        ),
      "verified remembered checkout hint",
    );
    await evaluate(
      "document.querySelector(" + JSON.stringify(locator) + ").focus()",
    );
    assert.equal(
      await evaluate(
        'document.activeElement.closest("[data-repo-path]").dataset.repoPath',
      ),
      main,
    );
    if (action === "context-menu-main") {
      const rect = await evaluate(
        "(()=>{const r=document.activeElement.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()",
      );
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...rect });
      await send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        button: "right",
        clickCount: 1,
        ...rect,
      });
      await send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        button: "right",
        clickCount: 1,
        ...rect,
      });
      await until(
        () =>
          evaluate(
            '[...document.querySelectorAll("[role=menuitem]")].some(n=>n.innerText.trim()==="Open in main workspace")',
          ),
        "right click exact main escape",
      );
      assert.equal(
        await evaluate(
          '[...document.querySelectorAll("[role=menuitem]")].some(n=>n.innerText.trim()==="Copy repo path")',
        ),
        true,
      );
      await evaluate(
        '[...document.querySelectorAll("[role=menuitem]")].find(n=>n.innerText.trim()==="Open in main workspace").click()',
      );
    } else {
      const modifiers = action === "shift-enter-main" ? 8 : 0;
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Enter",
        code: "Enter",
        windowsVirtualKeyCode: 13,
        modifiers,
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Enter",
        code: "Enter",
        windowsVirtualKeyCode: 13,
        modifiers,
      });
    }
    const target = action === "enter-linked" ? linked : main;
    const targetId = JSON.stringify(["repository", target]);
    const priorId = JSON.stringify(["repository", prior]);
    await until(
      () =>
        evaluate(
          '(()=>{const landing=document.querySelector("[data-fixture-actual-repo-landing]");const tabs=[...document.querySelectorAll("[data-document-kind=repository]")];return landing?.dataset.fixtureActualRepoLanding===' +
            JSON.stringify(target) +
            " && tabs.length===2 && new Set(tabs.map(t=>t.dataset.workDocument)).size===2 && tabs.some(t=>t.dataset.workDocument===" +
            JSON.stringify(priorId) +
            ") && tabs.some(t=>t.dataset.workDocument===" +
            JSON.stringify(targetId) +
            ' && t.querySelector("[role=tab]")?.getAttribute("aria-selected")==="true");})()',
        ),
      "actual selected precise checkout tab: " + target,
    );
    evidence("GE-REP-005", "real-repo-grid-checkout-navigation", action);
  }
  // Same-name clone identity and Review default: actual My Work row click,
  // exact live-origin proof through synthetic local Git, real selected MR tab.
  for (const [mode, title, target, host, repoPath, authority] of [
    [
      "automatic",
      "Identity primary review",
      "/Fixture/first/repo",
      "git.example.test",
      "team-a/shared/repo",
      "git.example.test",
    ],
    [
      "explicit",
      "Identity primary review",
      "/Fixture/chosen/repo",
      "git.example.test",
      "team-a/shared/repo",
      "git.example.test",
    ],
    [
      "stale",
      "Identity primary review",
      "/Fixture/first/repo",
      "git.example.test",
      "team-a/shared/repo",
      "git.example.test",
    ],
    [
      "host",
      "Identity alternate host review",
      "/Fixture/other/repo",
      "git.other.test",
      "team-a/shared/repo",
      "git.other.test",
    ],
    [
      "namespace",
      "Identity alternate namespace review",
      "/Fixture/namespace/repo",
      "git.example.test",
      "team-b/shared/repo",
      "git.example.test",
    ],
    [
      "port",
      "Identity alternate port review",
      "/Fixture/port/repo",
      "git.example.test",
      "team-a/shared/repo",
      "git.example.test:8443",
    ],
  ]) {
    const url =
      fixture +
      "?page=mywork&layout=vertical&dark=0&review-identity-demo=" +
      mode;
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    const titleExpr =
      '[...document.querySelectorAll("button,span,a")].find(n=>n.textContent.trim()===' +
      JSON.stringify(title) +
      ")";
    await until(
      () =>
        evaluate(
          "location.href===" +
            JSON.stringify(url) +
            " && !!(" +
            titleExpr +
            ")",
        ),
      "My Work exact identity row " + title,
    );
    assert.equal(
      await evaluate(
        'document.querySelectorAll("[data-document-kind=mr]").length',
      ),
      0,
    );
    await evaluate("(" + titleExpr + ").click()");
    const id = JSON.stringify([host, repoPath, 42]),
      expectedUrl =
        "https://" + authority + "/" + repoPath + "/-/merge_requests/42";
    await until(
      () =>
        evaluate(
          '(()=>{const landing=document.querySelector("[data-fixture-review-landing]"), tabs=[...document.querySelectorAll("[data-document-kind=mr]")];return landing?.dataset.fixtureReviewLanding===' +
            JSON.stringify(target) +
            " && landing.dataset.fixtureReviewCheckout===" +
            JSON.stringify(target) +
            " && landing.dataset.fixtureReviewUrl===" +
            JSON.stringify(expectedUrl) +
            " && tabs.length===1 && tabs[0].dataset.workDocument===" +
            JSON.stringify(id) +
            ' && tabs[0].querySelector("[role=tab]")?.getAttribute("aria-selected")==="true";})()',
        ),
      "exact selected MR clone " + mode,
    );
    evidence("GE-REP-007", "actual-mywork-review-clone-identity", mode);
  }
  // My Works issue activation traverses the real store and issue panels,
  // with the selected issue deliberately absent from the first list page.
  for (const inList of [false, true]) {
    const url =
      fixture +
      "?page=mywork&layout=vertical&issue-route=1" +
      (inList ? "&issue-in-list=1" : "");
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && !!document.querySelector('[data-my-work-url$="/issues/807"]')`,
        ),
      "My Works issue",
    );
    await evaluate(
      `document.querySelector('[data-my-work-url$="/issues/807"]').click()`,
    );
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[data-fixture-issue-repository="/Demo/Juniper/lantern-studio"]') && !!document.querySelector('[data-row="remote:807"]') && document.body.innerText.includes("Detailed issue body for the exact selected record.")`,
        ),
      "exact issue revealed in repository",
      35000,
    );
    if (inList)
      await until(
        () =>
          evaluate(
            `document.querySelector('[data-row="remote:807"]')?.innerText.includes("Selected issue")===false && document.querySelector('[data-row="remote:119"]')!==null`,
          ),
        "issue row handoff to actual list",
      );
    await waitForCompositor("My Works issue repo tab");
    const result = await evaluate(
      `(()=>{const row=document.querySelector('[data-row="remote:807"]'),tab=document.querySelector('[data-document-kind="repository"] [aria-selected="true"]'),rect=row.getBoundingClientRect();return{rowText:row.innerText,selected:!!tab,visible:rect.height>0&&rect.top>=0&&rect.bottom<=innerHeight,duplicates:document.querySelectorAll('[data-row="remote:807"]').length};})()`,
    );
    assert.ok(
      result.selected && result.visible && result.duplicates === 1,
      JSON.stringify(result),
    );
    assert.ok(
      result.rowText.includes("Selected issue") === !inList &&
        result.rowText.includes("#807"),
      JSON.stringify(result),
    );
    if (captureDir) {
      const shot = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      await writeFile(
        path.join(
          captureDir,
          inList ? "mywork-issue-in-list.png" : "mywork-issue-revealed.png",
        ),
        Buffer.from(shot.data, "base64"),
      );
    }
    evidence(
      "GE-MY-004",
      "exact-repository-issue-identity-and-visibility",
      inList ? "in-list" : "off-first-page",
    );
    console.log("My Works issue exact route " + JSON.stringify(result));
  }
  // Expanded Vertical uses the exact same queue hover popover as Compact.
  for (const [layout, dark] of [
    ["vertical", false],
    ["compact", false],
    ["vertical", true],
    ["compact", true],
  ]) {
    const url =
      fixture +
      `?page=mywork&layout=${layout}&dark=${dark ? 1 : 0}&aggregate=1`;
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)}&&!!document.querySelector('#work-tab-home')&&!!document.querySelector('select[aria-label="Work queues"]')`,
        ),
      "vertical queue picker",
    );
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: 1000,
      y: 800,
    });
    await until(
      () =>
        evaluate(
          `document.querySelector('[data-my-work-url^="https://github.com/"]')!==null&&!document.querySelector('[role="menu"][aria-label="Work queues"]')`,
        ),
      "mixed-provider work table",
    );
    await waitForCompositor("My Work queue picker baseline");
    if (captureDir) {
      const shot = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      await writeFile(
        path.join(
          captureDir,
          `mywork-queue-picker-${layout}-${dark ? "dark" : "light"}.png`,
        ),
        Buffer.from(shot.data, "base64"),
      );
    }
    const before = await evaluate(
      `(()=>{const tab=document.querySelector('#work-tab-home'),r=tab.getBoundingClientRect();return{noArrow:!document.querySelector('button[aria-label="Collapse work queues"],button[aria-label="Expand work queues"]'),noInline:!document.querySelector('#work-sidebar-queue-host'),x:r.x+r.width/2,y:r.y+r.height/2};})()`,
    );
    assert.ok(before.noArrow && before.noInline, JSON.stringify(before));
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: before.x,
      y: before.y,
    });
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[role="menu"][aria-label="Work queues"]')`,
        ),
      "shared queue hover",
    );
    await waitForCompositor("Work queues hover");
    const menu = await evaluate(
      `(()=>{const m=document.querySelector('[role="menu"][aria-label="Work queues"]'),r=m.getBoundingClientRect(),items=[...m.querySelectorAll('[role="menuitemradio"]')],item=items[Math.floor(items.length/2)],q=item.getBoundingClientRect();const allHit=items.every(el=>{const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));});return{x:q.x+q.width/2,y:q.y+q.height/2,hit:allHit,width:r.width,right:r.right,items:items.length};})()`,
    );
    assert.ok(
      menu.hit && menu.items >= 5 && menu.right <= 1440,
      JSON.stringify(menu),
    );
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: menu.x,
      y: menu.y,
    });
    await delay(300);
    assert.ok(
      await evaluate(
        `!!document.querySelector('[role="menu"][aria-label="Work queues"]')`,
      ),
    );
    if (captureDir) {
      const shot = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      await writeFile(
        path.join(
          captureDir,
          `work-queues-hover-${layout}-${dark ? "dark" : "light"}.png`,
        ),
        Buffer.from(shot.data, "base64"),
      );
    }
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: 1000,
      y: 800,
    });
    await until(
      () =>
        evaluate(
          `!document.querySelector('[role="menu"][aria-label="Work queues"]')`,
        ),
      "queue hover dismissed",
    );
    await evaluate(
      `document.querySelector('#work-tab-home').focus();document.querySelector('#work-tab-home').dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}));`,
    );
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[role="menu"][aria-label="Work queues"]')`,
        ),
      "queue keyboard opened",
    );
    await evaluate(
      `document.querySelector('[role="menu"][aria-label="Work queues"] [role="menuitemradio"]:last-child').click()`,
    );
    await until(
      () =>
        evaluate(
          `!document.querySelector('[role="menu"][aria-label="Work queues"]') && document.querySelector('select[aria-label="Work queues"]').value==="issues"`,
        ),
      "queue selection applied",
    );
    evidence(
      "GE-APP-005",
      "queue-hover-pointer-keyboard-and-selection",
      layout + "/" + (dark ? "dark" : "light"),
    );
    console.log(
      "Work queues shared hover " + layout + " " + JSON.stringify(menu),
    );
  }
  // Horizontal documents fit their intrinsic content; activation may reveal
  // more of a long MR, but may not reserve that space for a short MR. Keep
  // the Vertical/Compact full-row geometry and the existing close targets.
  for (const [layout, width, height, dark] of [
    ["horizontal", 1440, 900, false],
    ["horizontal", 1440, 900, true],
    ["horizontal", 640, 768, false],
    ["vertical", 1440, 900, false],
    ["compact", 1440, 900, true],
  ]) {
    const url =
      fixture + `?page=mywork&layout=${layout}&dark=${dark ? 1 : 0}&tabfit=1`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    const target = () =>
      `[data-work-document][data-document-kind="mr"] [role="tab"]`;
    const tabProbe = (number) =>
      `[...document.querySelectorAll('${target(number)}')].find(tab => tab.textContent.includes("!${number}") || tab.getAttribute("aria-label")?.startsWith("!${number} "))`;
    await until(
      () =>
        evaluate(
          `location.href === ${JSON.stringify(url)} && !!(${tabProbe(701)}) && !!(${tabProbe(702)}) && !!(${tabProbe(703)})`,
        ),
      "horizontal tab fixtures",
    );
    const geometry = (number) =>
      evaluate(`(() => {
      const tab=${tabProbe(number)},pill=tab.closest('[data-work-document]'),rail=pill.closest('.work-titlebar-rail'),close=pill.querySelector('button[aria-label^="Close"]'),title=tab.children[1],p=pill.getBoundingClientRect(),c=close?.getBoundingClientRect(),t=title.getBoundingClientRect();
      return {width:p.width, height:p.height, titleWidth:t.width, titleScrollWidth:title.scrollWidth, titleOverflow:getComputedStyle(title).textOverflow, closeWidth:c?.width??0, closeHeight:c?.height??0, closeGap:c?c.left-t.right:null, closeInside:c?c.right<=p.right+1:true, railWidth:rail.clientWidth, railScroll:rail.scrollWidth, bodyWidth:document.body.scrollWidth, active:tab.getAttribute("aria-selected")==="true", railCollapsed:!!pill.closest('[data-collapsed]')};
    })()`);
    const inactive = await geometry(701);
    const adjacent = await geometry(703);
    await evaluate(`(${tabProbe(701)}).click()`);
    await until(
      () =>
        evaluate(`(${tabProbe(701)}).getAttribute('aria-selected')==="true"`),
      "active short tab",
    );
    await waitForCompositor("Active short workspace tab");
    const short = await geometry(701);
    if (layout === "horizontal") {
      assert.ok(short.width < 208, JSON.stringify(short));
      assert.ok(
        short.titleScrollWidth <= short.titleWidth + 1,
        JSON.stringify(short),
      );
      assert.ok(
        short.closeGap >= 0 && short.closeGap <= 12,
        JSON.stringify(short),
      );
      assert.ok(
        short.closeWidth >= 20 && short.closeHeight >= 20 && short.closeInside,
        JSON.stringify(short),
      );
      assert.ok(
        Math.abs(short.width - inactive.width) <= 12,
        JSON.stringify({ short, inactive }),
      );
      assert.equal((await geometry(703)).width, adjacent.width);
      assert.ok(short.bodyWidth <= width + 1, JSON.stringify(short));
    } else {
      assert.equal(short.width, inactive.width);
      assert.equal(short.width, adjacent.width);
    }
    if (captureDir) {
      const shot = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      await writeFile(
        path.join(
          captureDir,
          `active-tab-short-${layout}-${width}-${dark ? "dark" : "light"}.png`,
        ),
        Buffer.from(shot.data, "base64"),
      );
    }
    await evaluate(`(${tabProbe(702)}).click()`);
    await until(
      () =>
        evaluate(`(${tabProbe(702)}).getAttribute('aria-selected')==="true"`),
      "active long tab",
    );
    await waitForCompositor("Active long workspace tab");
    const long = await geometry(702);
    if (layout === "horizontal") {
      assert.ok(
        long.width <= 625 && long.width > short.width,
        JSON.stringify(long),
      );
      assert.ok(
        long.titleScrollWidth > long.titleWidth &&
          long.titleOverflow === "ellipsis",
        JSON.stringify(long),
      );
      assert.ok(
        long.closeWidth >= 20 && long.closeInside,
        JSON.stringify(long),
      );
      assert.ok(long.bodyWidth <= width + 1, JSON.stringify(long));
      if (width === 640)
        assert.ok(long.railScroll > long.railWidth, JSON.stringify(long));
    } else {
      assert.equal(long.width, short.width);
      assert.equal(long.height, short.height);
    }
    if (captureDir) {
      const shot = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      await writeFile(
        path.join(
          captureDir,
          `active-tab-long-${layout}-${width}-${dark ? "dark" : "light"}.png`,
        ),
        Buffer.from(shot.data, "base64"),
      );
    }
    if (layout === "horizontal" && width === 1440) {
      await send("Emulation.setDeviceMetricsOverride", {
        width: 640,
        height: 768,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await until(
        async () => (await geometry(702)).railWidth < long.railWidth,
        "resized tab rail",
      );
      const narrow = await geometry(702);
      assert.ok(
        narrow.active &&
          narrow.width < long.width &&
          narrow.closeInside &&
          narrow.closeWidth >= 20,
      );
      assert.ok(
        narrow.railScroll > narrow.railWidth && narrow.bodyWidth <= 641,
      );
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await until(
        async () => (await geometry(702)).railWidth === long.railWidth,
        "restored tab rail",
      );
      assert.equal((await geometry(702)).width, long.width);
    }
    if (layout !== "compact") {
      await evaluate(
        `(${tabProbe(702)}).closest('[data-work-document]').querySelector('button[aria-label^="Close"]').click()`,
      );
      await until(
        () => evaluate(`!(${tabProbe(702)})`),
        "close active long tab",
      );
    }
    evidence(
      "GE-APP-004",
      "active-content-fit-close-and-narrow-layout",
      layout + "/" + (dark ? "dark" : "light") + "/" + width,
    );
    console.log(
      `Tab content-fit ${layout} ${width} ${dark ? "dark" : "light"}: ${JSON.stringify({ short, long })}`,
    );
  }
  // The compact rail is narrower, not merely painted narrower. Preserve the
  // complete displayed MR number, accessible name, actual button geometry and
  // focus when navigating with the keyboard in both palettes.
  for (const [palette, width] of [
    ["apple-neutral-light", 1440],
    ["apple-neutral-dark", 1024],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const url =
      fixture +
      `?page=mywork&layout=compact&palette=${palette}&tabfit=1&compact-density=1`;
    await send("Page.navigate", { url });
    const idNumbers = [9876, 43508, 123456];
    const findTab = (n) =>
      `[...document.querySelectorAll('.work-vertical-tabs [role="tab"]')].find(e=>e.getAttribute("aria-label")?.startsWith("!${n} "))`;
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && ${idNumbers.map((n) => `!!(${findTab(n)})`).join(" && ")}`,
        ),
      "actual compact density fixtures",
    );
    await waitForCompositor("Narrow compact geometry");
    const probe = (n) =>
      evaluate(
        `(()=>{const tab=${findTab(n)},label=tab.querySelector(".work-compact-mr-id"),r=tab.getBoundingClientRect(),p=label.getBoundingClientRect(),rail=tab.closest(".work-vertical-tabs"),grip=rail.querySelector(".work-rail-resizer"),g=grip.getBoundingClientRect(),bounds=rail.getBoundingClientRect();return{rail:rail.offsetWidth,text:label.textContent,accessible:tab.getAttribute("aria-label"),width:r.width,height:r.height,labelWidth:p.width,scroll:label.scrollWidth,client:label.clientWidth,inside:p.left>=r.left-1&&p.right<=r.right+1,hit:tab.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),grip:g.left>=bounds.right-1&&g.right<=bounds.right+8&&g.left>=r.right,focus:tab.matches(":focus-visible"),outline:getComputedStyle(tab).outlineWidth};})()`,
      );
    for (const n of idNumbers) {
      const result = await probe(n);
      assert.equal(result.rail, 46);
      assert.equal(result.text, n === 9876 ? "!9876" : String(n));
      assert.ok(result.accessible.startsWith("!" + n + " "));
      assert.ok(
        result.scroll <= result.client + 1 &&
          result.inside &&
          result.hit &&
          result.grip,
        JSON.stringify(result),
      );
      assert.ok(
        result.width >= 40 && result.height >= 30,
        JSON.stringify(result),
      );
    }
    await evaluate(`(${findTab(9876)}).focus()`);
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: "ArrowDown",
      code: "ArrowDown",
      windowsVirtualKeyCode: 40,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "ArrowDown",
      code: "ArrowDown",
      windowsVirtualKeyCode: 40,
    });
    await until(
      () => evaluate(`document.activeElement===(${findTab(43508)})`),
      "keyboard focus reaches full five-digit MR",
    );
    const focused = await probe(43508);
    assert.equal(focused.focus, true);
    assert.equal(focused.outline, "2px");
    console.log(
      "Compact density actual " + palette + ": " + JSON.stringify(focused),
    );
  }
  // The Mentioned Me queue is an MR table, even with all repository groups
  // collapsed. Compare its production geometry with Mine in every layout.
  for (const [layout, width, height, dark] of [
    ["vertical", 1440, 900, false],
    ["compact", 1440, 900, false],
    ["horizontal", 1440, 900, false],
    ["vertical", 1440, 900, true],
    ["compact", 1024, 768, true],
    ["horizontal", 1440, 900, true],
  ]) {
    const url =
      fixture +
      `?page=mywork&layout=${layout}&dark=${dark ? 1 : 0}&mentioned=1`;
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
          `location.href === ${JSON.stringify(url)} && !!document.querySelector('[data-my-work-url]')`,
        ),
      "personal MR table",
    );
    await waitForCompositor("Personal MR table");
    const geometryProbe = `(() => {
      const table=document.querySelector('.work-list'),header=table.firstElementChild, row=table.querySelector('[data-my-work-url]'),group=table.querySelector('button[aria-expanded]');
      const toolbar=document.querySelector('[aria-label="My Work controls"]');
      const filter=toolbar.querySelector('[data-work-filter]');
      return { headerColumns:getComputedStyle(header).gridTemplateColumns, headerHeight:header.getBoundingClientRect().height, headerText:header.textContent, rowHeight:row?.getBoundingClientRect().height ?? null, rowColumns:row ? getComputedStyle(row).gridTemplateColumns : null, groupHeight:group.getBoundingClientRect().height, toolbarHeight:toolbar.getBoundingClientRect().height, filterHeight:filter.getBoundingClientRect().height, groupBackground:getComputedStyle(group).backgroundColor, listBackground:getComputedStyle(table).backgroundColor, bodyWidth:document.body.scrollWidth };
    })()`;
    const mine = await evaluate(geometryProbe);
    // Compact navigation exposes the existing queue picker; elsewhere select
    // the sidebar tab, not a fixture-only store mutation.
    await evaluate(`(() => {
      const picker=document.querySelector('select[aria-label="Work queues"]');
      if(picker){picker.value="mentioned";picker.dispatchEvent(new Event("change",{bubbles:true}));return;}
      const tab=[...document.querySelectorAll('[role="tab"]')].find(el=>el.textContent.includes("Mentioned Me"));if(!tab)throw Error("Missing Mentioned Me queue");tab.click();
    })()`);
    await until(
      () =>
        evaluate(
          `document.querySelectorAll('[data-my-work-url]').length === 3 && !document.querySelector(".work-list").innerText.includes("Improve navigation for workspace packages")`,
        ),
      "Mentioned Me rows",
    );
    await waitForCompositor("Mentioned Me");
    const mentioned = await evaluate(geometryProbe);
    assert.equal(mentioned.bodyWidth <= width + 1, true);
    assert.deepEqual(
      mentioned,
      mine,
      `Mentioned Me layout differs in ${layout} ${dark ? "dark" : "light"}`,
    );
    if (captureDir) {
      const shot = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      await writeFile(
        path.join(
          captureDir,
          `mywork-mentioned-${layout}-${width}-${dark ? "dark" : "light"}.png`,
        ),
        Buffer.from(shot.data, "base64"),
      );
    }
    await evaluate(
      `document.querySelectorAll('.work-list button[aria-expanded="true"]').forEach(button=>button.click())`,
    );
    await until(
      () =>
        evaluate(
          `document.querySelectorAll('[data-my-work-url]').length === 0`,
        ),
      "collapsed Mentioned Me groups",
    );
    const collapsed = await evaluate(geometryProbe);
    assert.equal(collapsed.headerText, mentioned.headerText);
    assert.equal(collapsed.headerColumns, mentioned.headerColumns);
    assert.equal(collapsed.headerHeight, mentioned.headerHeight);
    await evaluate(
      `document.querySelector('.work-list button[aria-expanded="false"]').click()`,
    );
    await until(
      () => evaluate(`document.querySelector('[data-my-work-url]') !== null`),
      "expanded Mentioned Me group",
    );
    evidence(
      "GE-MY-001",
      "mentioned-mine-list-geometry-and-collapse",
      layout + "/" + (dark ? "dark" : "light"),
    );
    console.log(
      `Mentioned Me parity ${layout} ${dark ? "dark" : "light"}: ${JSON.stringify(mentioned)}`,
    );
  }
  await verifyMyWorkQueueStyle({ fixture, send, evaluate, until, evidence });
  for (const [surface, layout, width, height, dark] of [
    ["mywork", "horizontal", 1440, 900, false],
    ["mywork", "vertical", 1440, 900, false],
    ["mywork", "compact", 1440, 900, false],
    ["mywork", "compact", 1024, 768, false],
    ["mywork", "vertical", 1440, 900, true],
    ["mywork", "compact", 1024, 768, true],
    ["repositories", "vertical", 1440, 900, false],
    ["repositories", "compact", 1440, 900, false],
    ["settings", "vertical", 1440, 900, false],
    ["settings", "compact", 1024, 768, true],
    ["settings", "vertical", 1440, 900, true],
    ["settings", "compact", 1440, 900, false],
    ["settings", "horizontal", 1440, 900, false],
    ["repositories", "horizontal", 1440, 900, false],
    ["all-worktrees", "horizontal", 1440, 900, false],
    ["help", "horizontal", 1024, 768, false],
    ["help", "vertical", 1440, 900, false],
    ["help", "compact", 1440, 900, false],
    ["help", "compact", 1024, 768, true],
    ["all-worktrees", "vertical", 1440, 900, false],
    ["all-worktrees", "compact", 1440, 900, false],
    ["all-worktrees", "compact", 1024, 768, true],
  ]) {
    const url =
      fixture + `?page=${surface}&layout=${layout}&dark=${dark ? 1 : 0}`;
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
          `document.fonts.status === "loaded" && location.href === ${JSON.stringify(url)} && !!document.querySelector(".gd-desktop-content")`,
        ),
      surface,
    );
    if (surface === "mywork") {
      await until(
        () => evaluate('!!document.querySelector("[data-my-work-url]")'),
        "actual My Works rows",
      );
    }
    if (surface === "repositories") {
      await until(
        () =>
          evaluate(
            `!!document.querySelector('ul[aria-label="All worktrees"]') && document.querySelector('ul[aria-label="All worktrees"]').textContent.includes("feat/sample-navigation")`,
          ),
        "actual linked Worktree row",
      );
    }
    if (surface === "settings") {
      await until(
        () => evaluate('!!document.querySelector("[data-layout-preview]")'),
        "actual layout picker",
      );
    }
    if (surface === "all-worktrees") {
      await until(
        () =>
          evaluate(
            'document.querySelectorAll("[data-worktree-table-scroll] li").length >= 8',
          ),
        "first worktree batch",
      );
      const initial = await evaluate(
        'document.querySelectorAll("[data-worktree-table-scroll] li").length',
      );
      assert.ok(initial < 21, "initial batch should not mount all rows");
      assert.ok(
        await evaluate(
          '!Array.from(document.querySelectorAll("button")).some(b=>b.textContent.trim()==="Show more worktrees")',
        ),
      );
      await evaluate(
        'document.querySelector("[data-worktree-table-scroll]").scrollTop = document.querySelector("[data-worktree-table-scroll]").scrollHeight',
      );
      await until(
        () =>
          evaluate(
            'document.querySelectorAll("[data-worktree-table-scroll] li").length > ' +
              initial,
          ),
        "automatically appended worktree rows",
      );
      await checkWorktreeTableScroll({ evaluate, send, until });
      evidence(
        "GE-WT-002",
        "worktree-sticky-header-and-inset-scrollbars",
        `${layout}/${width}/${height}`,
      );
      await evaluate(
        'document.querySelector("[data-worktree-table-scroll]").scrollTop = 0',
      );
    }
    await waitForCompositor(surface);
    // Resting tabs must not form individual tiles on the rail. Test the
    // computed production CSS rather than inferring it from a class name.
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: width - 5,
      y: height - 5,
    });
    const tabSurfaces = await evaluate(`(() => {
      const root = document.querySelector(".work-document-strip");
      const items = [...root.querySelectorAll(".work-document-pill")].filter(e => e.getClientRects().length);
      return items.map(e => {
        const tab = e.matches('[role="tab"]') ? e : e.querySelector('[role="tab"]');
        const background = getComputedStyle(e).backgroundColor;
        return { selected: tab?.getAttribute("aria-selected") === "true", background,
          label: tab?.getAttribute("data-work-tab") };
      });
    })()`);
    const selectedTabs = tabSurfaces.filter((tab) => tab.selected);
    assert.equal(selectedTabs.length, 1, JSON.stringify(tabSurfaces));
    for (const tab of tabSurfaces) {
      assert.equal(
        tab.background === "rgba(0, 0, 0, 0)",
        true,
        JSON.stringify(tab),
      );
    }
    const selectionMaterial = await evaluate(`(() => {
      const item=document.querySelector('[data-glass-group="workspace"] [data-glass-selection]');
      return {visible:!!item && !item.hidden,background:getComputedStyle(item).backgroundColor};
    })()`);
    assert.ok(selectionMaterial.visible);
    assert.notEqual(selectionMaterial.background, "rgba(0, 0, 0, 0)");
    assert.notEqual(
      selectionMaterial.background,
      "rgb(0, 0, 0)",
      "fixed entries use a shared theme material, never black tiles",
    );
    if (surface === "settings" || surface === "mywork") {
      // A clean compositor is not enough if two real DOM surfaces overlap.
      // Check the actual controls and their hit targets as well as the count.
      const controls = await evaluate(`(() => {
        const shown = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
        const inspect = e => {
          const r = e.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
          return { text:e.textContent.trim(), x:r.x, y:r.y, right:r.right, bottom:r.bottom, width:r.width, height:r.height, hit:e.contains(hit) };
        };
        if (${JSON.stringify(surface)} === "settings") {
          const previews = [...document.querySelectorAll("[data-layout-preview]")].filter(shown);
          const radios = previews.map(e => e.closest("label")?.querySelector('input[type="radio"]')).filter(Boolean);
          const main = document.querySelector(".gd-desktop-content main");
          return { previews:previews.map(e=>inspect(e.closest("label"))), values:radios.map(e=>e.value), checked:radios.filter(e=>e.checked).map(e=>e.value), mainText:main?.innerText ?? "", general:[...document.querySelectorAll(".gd-desktop-content main")].filter(e=>shown(e) && e.innerText.includes("App behavior")).length };
        }
        const header = document.querySelector('[aria-label="My Work controls"]');
        const status = [...header.querySelectorAll('.work-status-switch button')].filter(shown);
        const search = [...header.querySelectorAll('[data-work-filter]')].filter(shown);
        const queues = [...header.querySelectorAll('select[aria-label="Work queues"]')].filter(shown);
        const scope = document.querySelector('.my-work-design [aria-label="Personal merge request scope"]');
        const list = document.querySelector(".my-work-design .work-list");
        const section = document.querySelector(".my-work-design > section");
        const body = section?.querySelector(":scope > [data-workspace-toolbar-align]");
        const parentCss = getComputedStyle(section);
        const parentRect = section.getBoundingClientRect(), headerRect=header.getBoundingClientRect();
        const expectedTop = section.contains(header)
          ? headerRect.bottom + parseFloat(parentCss.rowGap)
          : parentRect.top + parseFloat(parentCss.paddingTop);
        const bodyGeometry = body && list ? {
          direct: list.parentElement === body,
          actualTop: body.getBoundingClientRect().top,
          expectedTop,
          listDelta: list.getBoundingClientRect().top-body.getBoundingClientRect().top,
        } : null;
        return { status:status.map(inspect), search:search.map(inspect), queues:queues.map(inspect), header:inspect(header), unified:[...header.querySelectorAll(".ge-workbench-control")].filter(shown).map(inspect), bodyGeometry, scopeCount:scope?1:0, summaryWrappers:document.querySelectorAll(".my-work-design .ge-work-overview, .my-work-design .ge-overview-grid, .my-work-design .ge-overview-card").length };
      })()`);
      const noOverlap = (boxes) =>
        boxes.every((a, i) =>
          boxes
            .slice(i + 1)
            .every(
              (b) =>
                a.right <= b.x + 1 ||
                b.right <= a.x + 1 ||
                a.bottom <= b.y + 1 ||
                b.bottom <= a.y + 1,
            ),
        );
      if (surface === "settings") {
        assert.deepEqual(controls.values, [
          "horizontal",
          "vertical",
          "compact",
        ]);
        assert.deepEqual(controls.checked, [layout]);
        assert.ok(controls.mainText.includes("Workspace layout"));
        assert.equal(
          controls.general,
          0,
          "General must not remain visible behind Appearance",
        );
        assert.ok(
          controls.previews.every((b) => b.width > 0 && b.height > 0 && b.hit),
          JSON.stringify(controls),
        );
        assert.ok(noOverlap(controls.previews), JSON.stringify(controls));
      } else {
        assert.deepEqual(
          controls.status.map((b) => b.text),
          ["Open", "Merged", "Closed"],
        );
        assert.equal(
          controls.search.length,
          1,
          "only one visible My Work filter",
        );
        assert.equal(controls.queues.length, layout !== "horizontal" ? 1 : 0);
        assert.equal(
          controls.summaryWrappers,
          0,
          "no My Work summary cards or wrapper",
        );
        assert.equal(
          controls.scopeCount,
          0,
          "no duplicate personal category row",
        );
        const body = controls.bodyGeometry;
        assert.ok(
          body?.direct &&
            Math.abs(body.actualTop - body.expectedTop) <= 1 &&
            Math.abs(body.listDelta) <= 1,
          JSON.stringify(body),
        );
        evidence(
          "GE-MY-001",
          "mywork-no-secondary-category-row",
          layout + "/" + (dark ? "dark" : "light") + "/" + width,
        );
        assert.ok(controls.unified.length >= 7, JSON.stringify(controls));
        assert.ok(
          controls.unified.every(
            (control) => Math.abs(control.height - 32) < 1,
          ),
          JSON.stringify(controls.unified),
        );
        const boxes = [
          ...controls.status,
          ...controls.search,
          ...controls.queues,
        ];
        assert.ok(
          boxes.every(
            (b) =>
              b.width > 0 &&
              b.height > 0 &&
              b.hit &&
              b.x >= controls.header.x - 1 &&
              b.right <= controls.header.right + 1 &&
              b.y >= controls.header.y - 1 &&
              b.bottom <= controls.header.bottom + 1,
          ),
          JSON.stringify(controls),
        );
        assert.ok(noOverlap(boxes), JSON.stringify(controls));
      }
    }
    const geometry = await evaluate(`(() => {
      const frame=document.querySelector(".gd-desktop-content");
      const rail=document.querySelector(".work-vertical-tabs");
      const rect=(el)=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}};
      return {content:rect(frame),rail:rail?rect(rail):null,bodyWidth:document.body.scrollWidth,bodyHeight:document.body.scrollHeight,railBorder:rail?getComputedStyle(rail).borderRightWidth:null,railRadius:rail?getComputedStyle(rail).borderRadius:null,railBackground:rail?getComputedStyle(rail).backgroundColor:null,railImage:rail?getComputedStyle(rail).backgroundImage:null,railBackdrop:rail?getComputedStyle(rail).backdropFilter:null,railShadow:rail?getComputedStyle(rail).boxShadow:null,directNavigation:!!rail?.matches(".gd-desktop-frame > .work-vertical-tabs:has(+ .gd-desktop-content)"),headerBorder:getComputedStyle(document.querySelector(".work-titlebar-tabs")).borderBottomWidth,uiFont:getComputedStyle(document.body).fontFamily};
    })()`);
    if (captureDir) {
      const capture = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      await writeFile(
        path.join(
          captureDir,
          `${surface}-${layout}-${width}-${dark ? "dark" : "light"}.png`,
        ),
        Buffer.from(capture.data, "base64"),
      );
    }
    assert.ok(
      geometry.content.width > 0 &&
        geometry.content.right <= width + 1 &&
        geometry.content.bottom <= height + 1,
      JSON.stringify(geometry),
    );
    assert.ok(
      geometry.bodyWidth <= width + 1 && geometry.bodyHeight <= height + 1,
      JSON.stringify(geometry),
    );
    if (layout !== "horizontal") {
      assert.ok(
        geometry.rail.x >= 5 &&
          Math.abs(geometry.content.x - geometry.rail.right) <= 1,
        JSON.stringify(geometry),
      );
      assert.equal(geometry.railBorder, "0px");
      assert.equal(geometry.railRadius, "0px");
      assert.equal(geometry.railBackground, "rgba(0, 0, 0, 0)");
      assert.equal(geometry.railImage, "none");
      assert.equal(geometry.railBackdrop, "none");
      assert.equal(geometry.railShadow, "none");
      assert.equal(geometry.directNavigation, true);
    } else assert.equal(geometry.rail, null);
    await checkWorkspacePanelGap({
      evaluate,
      layout,
      selector: {
        mywork: ".work-list",
        repositories: ".repositories-card",
        settings: ".gd-section-rail",
        help: ".gd-section-rail",
        "all-worktrees": ".ge-worktrees-table",
      }[surface],
    });
    if (surface === "settings") {
      const chat = await evaluate(`(() => {
        const toggles=[...document.querySelectorAll(".ge-workspace-chat-toggle")].filter(e=>e.getClientRects().length);
        const rail=document.querySelector(".ge-settings-frame .gd-section-rail"),detail=document.querySelector(".ge-settings-frame .gd-settings-surface");
        const toggle=toggles[0];
        const toolbar=toggle?.closest(".ge-settings-toolbar"), rect=toolbar?.getBoundingClientRect();
        const frame=document.querySelector(".gd-desktop-content"), frameRect=frame.getBoundingClientRect(), rootStyle=getComputedStyle(frame);
        const row=parseFloat(getComputedStyle(toolbar).getPropertyValue("--ge-toolbar-row-height"))||36;
        const zoom=parseFloat(rootStyle.zoom)||1;
        const inlineTop=!!rect && Math.abs(rect.top-frameRect.top-parseFloat(rootStyle.paddingTop)*zoom)<=1.5;
        const inlineHeight=!!rect && Math.abs(rect.height-row*zoom)<=1.5;
        const inlineBody=!!rect && Math.abs(rail.getBoundingClientRect().top-rect.bottom)<=1.5 && Math.abs(detail.getBoundingClientRect().top-rect.bottom)<=1.5;
        const topAndHeight=${JSON.stringify(layout)}==="horizontal" ? inlineTop&&inlineHeight&&inlineBody : true;
        return {count:toggles.length,text:toggle?.textContent.trim(),pressed:toggle?.getAttribute("aria-pressed"),docked:!!toggle?.closest(".work-titlebar-workspace-host"),inline:toolbar?.hasAttribute("data-inline"),topAndHeight,heading:!!document.querySelector(".ge-settings-frame .ge-page-heading"),aligned:Math.abs(rail.getBoundingClientRect().top-detail.getBoundingClientRect().top)<=1};
      })()`);
      assert.deepEqual(chat, {
        count: 1,
        text: "",
        pressed: "false",
        docked: layout !== "horizontal",
        inline: layout === "horizontal",
        topAndHeight: true,
        heading: false,
        aligned: true,
      });
    }
    // Check the actual workspace and body origin, not hardcoded per-page offsets.
    const shellAlignment = await evaluate(`(() => {
      const frame=document.querySelector(".gd-desktop-content");
      const rail=document.querySelector(".work-vertical-tabs");
      const r=frame.getBoundingClientRect();
      const origin=r.top+parseFloat(getComputedStyle(frame).paddingTop);
      const layout=${JSON.stringify(layout)};
      const surface=${JSON.stringify(surface)};
      const selector={
        mywork:".my-work-design > section",
        repositories:layout==="horizontal"?".repositories-frame":".repositories-layout",
        settings:layout==="horizontal"?".ge-settings-toolbar[data-inline]":".gd-section-rail",
        help:layout==="horizontal"?".ge-help-toolbar":".gd-section-rail",
        "all-worktrees":layout==="horizontal"?".ge-all-worktrees-toolbar":"[data-workspace-toolbar-align]"
      }[surface];
      const primary=frame.querySelector(selector);
      return {origin, frameTop:r.top, rail:rail?.getBoundingClientRect().top, primary:primary?.getBoundingClientRect().top};
    })()`);
    assert.ok(
      Math.abs(shellAlignment.origin - shellAlignment.frameTop - 6) <= 1,
      JSON.stringify(shellAlignment),
    );
    if (layout !== "horizontal") {
      assert.ok(
        Math.abs(shellAlignment.rail - shellAlignment.origin) <= 1,
        JSON.stringify(shellAlignment),
      );
      const selected = await evaluate(`(() => {
        const rail=document.querySelector(".work-vertical-tabs");
        const layer=rail.querySelector("[data-glass-selection]");
        const active=rail.querySelector('[data-work-tab][aria-selected="true"]');
        const pill=active.closest(".work-document-pill");
        const p=pill.getBoundingClientRect(), l=layer.getBoundingClientRect(), r=rail.getBoundingClientRect();
        const style=getComputedStyle(layer);
        return {same:["x","y","width","height"].every(k=>Math.abs(p[k]-l[k])<2),
          contained:l.top>=r.top && l.left>=r.left && l.right<=r.right+1 && l.bottom<=r.bottom+1,
          radius:parseFloat(style.borderTopLeftRadius), shadow:style.boxShadow,
          borderWidths:[style.borderTopWidth,style.borderRightWidth,style.borderBottomWidth,style.borderLeftWidth],
          selectedTint:style.backgroundColor,
          railShadow:getComputedStyle(rail).boxShadow,
          railBorder:getComputedStyle(rail).borderTopWidth,
          clickable:active.contains(document.elementFromPoint(p.x+p.width/2,p.y+p.height/2)),
          pointer:style.pointerEvents};
      })()`);
      assert.ok(
        selected.same &&
          selected.contained &&
          selected.radius > 0 &&
          selected.clickable,
        JSON.stringify(selected),
      );
      assert.equal(selected.pointer, "none");
      assert.equal(
        selected.shadow,
        "none",
        "no decorative outline or reflection can clip the moving tint",
      );
      assert.ok(
        selected.borderWidths.every((w) => w === "0px"),
        JSON.stringify(selected),
      );
      assert.notEqual(selected.selectedTint, "rgba(0, 0, 0, 0)");
      assert.equal(selected.railShadow, "none");
      assert.equal(selected.railBorder, "0px");
    }
    if (surface === "settings" || surface === "help") {
      const panelGeometry = await evaluate(`(() => {
        const shell=document.querySelector(".ge-rounded-scroll-shell");
        const root=shell.querySelector(':scope > [data-slot="scroll-area"]');
        const viewport=root.querySelector('[data-slot="scroll-area-viewport"]');
        const s=shell.getBoundingClientRect(), v=root.getBoundingClientRect();
        const inset=[v.top-s.top,v.left-s.left,s.right-v.right,s.bottom-v.bottom];
        return {inset,radius:parseFloat(getComputedStyle(shell).borderRadius),overflow:getComputedStyle(viewport).overflowY};
      })()`);
      assert.ok(
        panelGeometry.radius > 0 && panelGeometry.inset.every((n) => n >= 4),
        JSON.stringify(panelGeometry),
      );
      assert.ok(
        Math.max(...panelGeometry.inset) - Math.min(...panelGeometry.inset) <=
          1,
        JSON.stringify(panelGeometry),
      );
      assert.match(panelGeometry.overflow, /auto|scroll/);
    }
    assert.ok(
      Math.abs(shellAlignment.primary - shellAlignment.origin) <= 1,
      JSON.stringify(shellAlignment),
    );
    const titlebarControls = await evaluate(`(() => {
      const toggle = document.querySelector(".work-layout-toggle");
      const terminal = document.querySelector(".work-titlebar-review-chat-host button") ?? document.querySelector("[data-global-activity]") ?? document.querySelector('.work-titlebar-tabs button[aria-label="Global search"]');
      const t = toggle.getBoundingClientRect(), k = terminal.getBoundingClientRect();
      return { right:innerWidth-t.right, x:t.x, y:t.y, lastX:k.x, lastRight:innerWidth-k.right, shortcutButton:!!document.querySelector('.work-titlebar-tabs button[aria-label="Keyboard shortcuts"]') };
    })()`);
    assert.ok(
      Math.abs(titlebarControls.x - (layout === "compact" ? 4 : 12)) <= 1,
      JSON.stringify(titlebarControls),
    );
    assert.ok(
      Math.abs(titlebarControls.lastRight - 12) <= 1,
      JSON.stringify(titlebarControls),
    );
    assert.ok(
      titlebarControls.x < titlebarControls.lastX &&
        !titlebarControls.shortcutButton,
      JSON.stringify(titlebarControls),
    );
    if (
      layout !== "horizontal" &&
      (surface === "mywork" ||
        surface === "repositories" ||
        surface === "help" ||
        surface === "all-worktrees")
    ) {
      const alignment = await evaluate(`(() => {
        const anchor = document.querySelector("[data-workspace-toolbar-align]");
        const host = document.querySelector(".work-titlebar-workspace-host");
        const first = host?.querySelector(".work-status-switch, .repositories-action, select[aria-label='Work queues'], .ge-help-toolbar .ge-workbench-control, .ge-all-worktrees-toolbar .ge-workbench-control");
        const controls = document.querySelector(".work-layout-controls");
        const bar = controls.closest(".work-vertical-chrome");
        const content = anchor.closest(".gd-desktop-content");
        return {heading: anchor?.getBoundingClientRect().left, host: host?.getBoundingClientRect().left, first: first?.getBoundingClientRect().left, title: document.querySelector(".work-vertical-chrome-title")?.textContent, controlRight: controls.getBoundingClientRect().right, controlHeights:[...controls.querySelectorAll("button")].map(button=>button.getBoundingClientRect().height), gap:parseFloat(getComputedStyle(bar).columnGap), zoom:parseFloat(getComputedStyle(bar).zoom)||1, contentZoom:parseFloat(getComputedStyle(content).zoom)||1, inset:parseFloat(content.style.getPropertyValue("--work-titlebar-content-inset"))||0};
      })()`);
      assert.ok(
        Math.abs(
          alignment.host -
            (layout === "compact"
              ? Math.max(
                  alignment.heading,
                  alignment.controlRight + alignment.gap * alignment.zoom,
                )
              : alignment.heading),
        ) <= 1,
        JSON.stringify(alignment),
      );
      assert.ok(
        alignment.first >= alignment.host - 1,
        JSON.stringify(alignment),
      );
      assert.equal(alignment.title, "");
      assert.ok(
        alignment.host >=
          alignment.controlRight + alignment.gap * alignment.zoom - 1,
        JSON.stringify(alignment),
      );
      assert.equal(
        alignment.controlHeights.length,
        3,
        JSON.stringify(alignment),
      );
      assert.ok(
        alignment.controlHeights.every(
          (height) => Math.abs(height - 32 * alignment.zoom) <= 1,
        ),
        JSON.stringify(alignment),
      );
      assert.equal(alignment.inset, 0, JSON.stringify(alignment));
      console.log("Aligned titlebar: " + JSON.stringify(alignment));
      if (layout === "vertical") {
        await evaluate(
          `(() => {const rail=document.querySelector('[role="separator"][aria-label="Resize sidebar"]'); rail.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true,cancelable:true}));})()`,
        );
        await until(
          () =>
            evaluate(
              `(() => { const anchor=document.querySelector("[data-workspace-toolbar-align]"); const host=document.querySelector(".work-titlebar-workspace-host"); return anchor.getBoundingClientRect().left >= ${alignment.heading + 7} && Math.abs(anchor.getBoundingClientRect().left-host.getBoundingClientRect().left)<1;})()`,
            ),
          "titlebar follows sidebar resize",
        );
        await evaluate(
          `(() => {const rail=document.querySelector('[role="separator"][aria-label="Resize sidebar"]'); rail.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowLeft",bubbles:true,cancelable:true}));})()`,
        );
        await until(
          () =>
            evaluate(
              `(() => { const anchor=document.querySelector("[data-workspace-toolbar-align]"); const host=document.querySelector(".work-titlebar-workspace-host"); return Math.abs(anchor.getBoundingClientRect().left-${alignment.heading})<1 && Math.abs(anchor.getBoundingClientRect().left-host.getBoundingClientRect().left)<1;})()`,
            ),
          "titlebar alignment restored",
        );
        if (surface === "mywork" && width === 1440 && !dark) {
          await checkWorkspaceSidebarResizeMode({ evaluate, send, until });
          evidence(
            "GE-APP-003",
            "workspace-sidebar-drag-compact-and-back",
            "vertical/light/1440",
          );
        }
      }
    }
    if (layout !== "horizontal") {
      const rail = await evaluate(`(() => {
        const search = document.querySelector(".work-global-search");
        const footer = document.querySelector(".work-vertical-footer");
        const queues = document.querySelector(".work-sidebar-queues");
        return { search:!!search && !document.querySelector(".work-sidebar-search"), footer:!!footer, queueTransparent:!queues || getComputedStyle(queues).backgroundColor === "rgba(0, 0, 0, 0)" };
      })()`);
      assert.ok(
        rail.search && !rail.footer && rail.queueTransparent,
        JSON.stringify(rail),
      );
    }
    assert.equal(geometry.headerBorder, "0px");
    assert.ok(!geometry.uiFont.includes("JetBrains"), geometry.uiFont);
    console.log(
      `${surface} / ${layout} ${width}x${height}: ${JSON.stringify(geometry)}`,
    );
  }
  // The global search control belongs to existing chrome in every layout.
  // This journey uses the actual command palette and Settings screen, not a mock.
  for (const [layout, width, dark] of [
    ["vertical", 1440, false],
    ["compact", 1024, true],
    ["horizontal", 1440, false],
  ]) {
    const url =
      fixture +
      `?page=repositories&layout=${layout}&dark=${dark ? 1 : 0}&global-search=1`;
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
          `location.href===${JSON.stringify(url)} && !!document.querySelector(".work-global-search")`,
        ),
      "global search chrome",
    );
    const chrome = await evaluate(
      `(()=>{const control=document.querySelector(".work-global-search");return {right:control.getBoundingClientRect().right,top:control.getBoundingClientRect().top,height:control.getBoundingClientRect().height,rail:!!document.querySelector(".work-sidebar-search"),count:document.querySelectorAll(".work-global-search").length}})()`,
    );
    assert.equal(chrome.rail, false, JSON.stringify(chrome));
    assert.equal(chrome.count, 1, JSON.stringify(chrome));
    assert.ok(
      chrome.right > width - 150 && Math.abs(chrome.height - 32) < 1,
      JSON.stringify(chrome),
    );
    await evaluate('document.querySelector(".work-global-search").click()');
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[role="dialog"] input[aria-label="Search commands"]')`,
        ),
      "global search open",
    );
    await evaluate(
      `document.querySelector('[role="dialog"] input[aria-label="Search commands"]').focus()`,
    );
    await send("Input.insertText", { text: "interface zoom" });
    await until(
      () =>
        evaluate(
          `[...document.querySelectorAll('[role="dialog"] button')].some(el=>el.innerText.includes("Interface zoom")&&el.innerText.includes("Appearance"))`,
        ),
      "settings search result",
    );
    await evaluate(
      `[...document.querySelectorAll('[role="dialog"] button')].find(el=>el.innerText.includes("Interface zoom")&&el.innerText.includes("Appearance")).click()`,
    );
    await until(
      () =>
        evaluate(
          `document.activeElement?.dataset.settingsAnchor==="zoom"&&document.activeElement?.dataset.globalSearchHighlight==="true"`,
        ),
      "exact Settings control revealed",
    );
    console.log(
      "Global search real renderer",
      layout,
      width,
      dark,
      JSON.stringify(chrome),
    );
    evidence(
      "GE-APP-008",
      "global-search-titlebar-and-exact-settings-control",
      `${layout}/${dark ? "dark" : "light"}`,
    );
  }
  // Real production My Works with two providers on the same repository path.
  // Verify the new controls are in the compact toolbar and the group footer
  // requests just one repository, then exercise the provider filter.
  for (const [layout, width, height, dark] of [
    ["vertical", 1440, 900, false],
    ["compact", 1440, 900, false],
    ["horizontal", 1440, 900, false],
    ["compact", 1024, 768, true],
  ]) {
    const url =
      fixture +
      `?page=mywork&layout=${layout}&dark=${dark ? 1 : 0}&aggregate=1`;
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
          `location.href === ${JSON.stringify(url)} && !!document.querySelector('button[aria-label="Load more · demo/lantern-studio"]') && !!document.querySelector('select[aria-label="Work provider"]')`,
        ),
      "aggregated My Works",
    );
    await waitForCompositor("My Works providers");
    const geometry = await evaluate(
      `(() => {const filter=document.querySelector('select[aria-label="Work provider"]'),host=filter.closest('header'), footer=document.querySelector('button[aria-label="Load more · demo/lantern-studio"]');return {width:document.body.scrollWidth, height:host.getBoundingClientRect().height,controlHeight:filter.getBoundingClientRect().height,footerHeight:footer.getBoundingClientRect().height,groups:[...document.querySelectorAll('button[aria-expanded]')].map(x=>x.getAttribute('aria-label')).filter(x=>x&&x.includes('demo/lantern-studio on'))}})()`,
    );
    assert.ok(geometry.width <= width + 1, JSON.stringify(geometry));
    assert.ok(
      geometry.controlHeight <= 34 && geometry.controlHeight >= 28,
      JSON.stringify(geometry),
    );
    assert.ok(geometry.footerHeight <= 32, JSON.stringify(geometry));
    assert.equal(geometry.groups.length, 2, JSON.stringify(geometry));
    if (captureDir) {
      const screenshot = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      await writeFile(
        path.join(
          captureDir,
          `mywork-aggregate-${layout}-${width}-${dark ? "dark" : "light"}.png`,
        ),
        Buffer.from(screenshot.data, "base64"),
      );
    }
    await evaluate(
      `document.querySelector('button[aria-label="Load more · demo/lantern-studio"]').click()`,
    );
    await until(
      () =>
        evaluate(
          `document.body.textContent.includes('Add pagination regression') && !document.querySelector('button[aria-label="Load more · demo/lantern-studio"]')`,
        ),
      "repository continuation",
    );
    await evaluate(
      `(()=>{const select=document.querySelector('select[aria-label="Work provider"]');select.value="gitlab";select.dispatchEvent(new Event("change",{bubbles:true}));})()`,
    );
    await until(
      () =>
        evaluate(
          `!document.body.textContent.includes('Add pagination regression') && !document.querySelector('[data-my-work-url^="https://github.com/"]')`,
        ),
      "GitLab-only filter",
    );
    console.log(
      "My Works aggregate " + layout + " " + JSON.stringify(geometry),
    );
  }
  // One top utility anchor in all layouts and pages, including with an
  // empty inbox. Exercise actual Base UI geometry and unread actions.
  // Bundled themes share neutral content surfaces. Apple Neutral additionally
  // has an explicit neutral shell material, and legacy URLs test migration.
  const appleShell = {
    "apple-neutral-light": {
      token: "#eff0f1",
      backgrounds: [
        [239, 240, 241],
        [228, 230, 232],
        [232, 234, 236],
      ],
      alpha: 0.1,
    },
    "apple-neutral-dark": {
      token: "#242628",
      backgrounds: [
        [36, 38, 40],
        [40, 42, 44],
        [42, 44, 46],
      ],
      alpha: 0.12,
    },
  };
  const expectedNeutralChrome = (baseline, palette) =>
    appleShell[palette]
      ? {
          ...baseline,
          tokens: {
            ...baseline.tokens,
            "--ge-shell": appleShell[palette].token,
          },
        }
      : baseline;
  const checkAppleMaterial = async (palette, contrast, layout, surface) => {
    const expected = appleShell[palette];
    if (!expected) return;
    assert.deepEqual(contrast.backgrounds, expected.backgrounds, palette);
    assert.ok(
      Math.abs(contrast.seatAlpha - expected.alpha) <= 1 / 255,
      JSON.stringify(contrast),
    );
    if (layout !== "compact" || surface !== "repositories") return;
    // This supported accessibility media feature selects the same opaque
    // material fallback as reduced transparency. Verify alpha and AA, not
    // a synthesized full-opacity version of the translucent material.
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-contrast", value: "more" }],
    });
    try {
      assert.equal(
        await evaluate('matchMedia("(prefers-contrast: more)").matches'),
        true,
      );
      await waitForCompositor(palette + " opaque contrast material");
      const opaque = await evaluate(contrastProbe);
      assert.ok(
        opaque &&
          opaque.seatAlpha === 1 &&
          opaque.active >= 4.5 &&
          opaque.moving >= 4.5 &&
          opaque.idle >= 4.5 &&
          opaque.idleRest >= 4.5,
        JSON.stringify(opaque),
      );
      assert.deepEqual(opaque.backgrounds, [expected.backgrounds[0]], palette);
    } finally {
      await send("Emulation.setEmulatedMedia", { features: [] });
      await waitForCompositor(palette + " restored material");
    }
  };
  const themeShots = process.env.GE_THEME_MATRIX_DIR;
  if (themeShots) await mkdir(themeShots, { recursive: true });
  const bases = [
    "light",
    "warm-paper",
    "mist-blue",
    "sage",
    "soft-lavender",
    "teal",
    "indigo",
    "amber",
    "rose",
    "ink-gray",
  ];
  for (const [surface, layout, palettes] of [
    [
      "repositories",
      "compact",
      [...bases, "apple-neutral-light", ...bases.map((t) => t + "-white")],
    ],
    [
      "repositories",
      "vertical",
      ["light", "light-white", "apple-neutral-light"],
    ],
    ["mywork", "compact", ["light", "light-white", "apple-neutral-light"]],
    ["mywork", "vertical", ["light", "light-white", "apple-neutral-light"]],
  ]) {
    let baseline;
    const selectors = [
      ".work-titlebar-tabs",
      ".gd-desktop-content",
      surface === "repositories" ? ".repositories-group" : ".work-repo-heading",
    ];
    for (const palette of palettes) {
      const url =
        fixture + `?page=${surface}&layout=${layout}&palette=${palette}`;
      await send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await send("Page.navigate", { url });
      await until(
        () =>
          evaluate(
            `location.href === ${JSON.stringify(url)} && document.documentElement?.dataset.theme === ${JSON.stringify(palette.endsWith("-white") ? palette.slice(0, -6) : palette)} && !document.documentElement.hasAttribute("data-white-workspace") && !!document.querySelector(${JSON.stringify(selectors[2])})`,
          ),
        "theme " + palette,
      );
      await waitForCompositor("theme " + surface + "/" + palette);
      const observed = await evaluate(neutralSurfaceProbe(selectors));
      const contrast = await evaluate(contrastProbe);
      assert.ok(
        contrast &&
          contrast.active >= 4.5 &&
          contrast.moving >= 4.5 &&
          contrast.idle >= 4.5 &&
          contrast.idleRest >= 4.5,
        JSON.stringify(contrast),
      );
      if (!baseline) baseline = observed;
      else
        assert.deepEqual(
          observed,
          expectedNeutralChrome(baseline, palette),
          surface + " neutral chrome " + palette,
        );
      await checkAppleMaterial(palette, contrast, layout, surface);
      if (themeShots && palette === "light") {
        const screenshot = await send("Page.captureScreenshot", {
          format: "png",
        });
        await writeFile(
          path.join(themeShots, `${surface}-${layout}-${palette}.png`),
          Buffer.from(screenshot.data, "base64"),
        );
      }
    }
  }
  // Optional visual QA captures for all dark palettes, including both
  // workspace layouts on the default dark theme. No fixture-only CSS.
  const darkAuditDir = process.env.GE_DARK_AUDIT_DIR;
  {
    if (darkAuditDir) await mkdir(darkAuditDir, { recursive: true });
    const palettes = [
      "dark",
      "slate",
      "apple-neutral-dark",
      "warm-graphite",
      "deep-ocean",
      "smoked-violet",
      "teal-dark",
      "indigo-dark",
      "amber-dark",
      "rose-dark",
      "ink-gray-dark",
    ];
    for (const surface of ["mywork", "repositories"]) {
      for (const [layout, themes] of [
        ["compact", palettes],
        ["vertical", ["dark", "slate", "apple-neutral-dark"]],
      ]) {
        let baseline;
        for (const palette of themes) {
          const url =
            fixture + `?page=${surface}&layout=${layout}&palette=${palette}`;
          await send("Emulation.setDeviceMetricsOverride", {
            width: 1440,
            height: 900,
            deviceScaleFactor: 1,
            mobile: false,
          });
          await send("Page.navigate", { url });
          await until(
            () =>
              evaluate(
                `location.href === ${JSON.stringify(url)} && document.documentElement?.dataset.theme === ${JSON.stringify(palette)} && !!document.querySelector(${JSON.stringify(surface === "mywork" ? "[data-my-work-url]" : ".repositories-group")})`,
              ),
            "dark theme " + palette,
          );
          await waitForCompositor(surface + "/" + palette);
          const observed = await evaluate(
            neutralSurfaceProbe([
              ".work-titlebar-tabs",
              ".gd-desktop-content",
              surface === "repositories"
                ? ".repositories-group"
                : ".work-repo-heading",
            ]),
          );
          const contrast = await evaluate(contrastProbe);
          assert.ok(
            contrast &&
              contrast.active >= 4.5 &&
              contrast.moving >= 4.5 &&
              contrast.idle >= 4.5 &&
              contrast.idleRest >= 4.5,
            JSON.stringify(contrast),
          );
          if (palette === "dark") baseline = observed;
          else if (palette !== "slate")
            assert.deepEqual(
              observed,
              expectedNeutralChrome(baseline, palette),
              surface + " neutral dark chrome " + palette,
            );
          await checkAppleMaterial(palette, contrast, layout, surface);
          if (darkAuditDir) {
            const shot = await send("Page.captureScreenshot", {
              format: "png",
            });
            await writeFile(
              path.join(darkAuditDir, `${surface}-${layout}-${palette}.png`),
              Buffer.from(shot.data, "base64"),
            );
          }
        }
      }
    }
  }
  const activityDir = process.env.GE_ACTIVITY_DOCK_SCREENSHOT_DIR;
  if (activityDir) await mkdir(activityDir, { recursive: true });
  for (const [page, layout, width, height, dark] of [
    ["mywork", "vertical", 1440, 900, false],
    ["repositories", "compact", 1024, 768, true],
    ["help", "horizontal", 1440, 900, false],
    ["settings", "compact", 1440, 900, false],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", {
      url:
        fixture +
        `?page=${page}&layout=${layout}&dark=${dark ? 1 : 0}&activity=1`,
    });
    const bell = 'document.querySelector("[data-global-activity]")';
    await until(
      () =>
        evaluate(
          `!!(${bell}) && ${bell}.getAttribute("aria-label").includes("2 unread")`,
        ),
      "global bell with two unread items",
    );
    await until(
      () =>
        evaluate(
          `(() => {const b=${bell};const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()`,
        ),
      "reachable Activity bell after view transition",
    );
    const geometry = await evaluate(`(() => {
      const b = ${bell}; const chrome = b.closest(".work-titlebar-tabs");const search=chrome.querySelector('button[aria-label="Global search"]');
      const r = b.getBoundingClientRect(); const sr = search.getBoundingClientRect();
      const content = document.querySelector(".gd-desktop-content").getBoundingClientRect();
      return {count:document.querySelectorAll("[data-global-activity]").length, x:r.left,y:r.top,right:r.right,bottom:r.bottom,width:r.width, height:r.height, searchRight:sr.right,searchY:sr.top, shortcutButton:!!chrome.querySelector('button[aria-label="Keyboard shortcuts"]'),contentBottom:content.bottom, reachable:b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
    })()`);
    assert.equal(geometry.count, 1);
    assert.ok(
      geometry.y >= 0 &&
        geometry.bottom <= 42 &&
        geometry.x >= geometry.searchRight &&
        geometry.x - geometry.searchRight <= 8 &&
        Math.abs(geometry.searchY - geometry.y) <= 3 &&
        !geometry.shortcutButton &&
        geometry.reachable,
      "top-right bell aligned immediately after global search; no shortcut button",
    );
    assert.ok(geometry.contentBottom >= height - 1, "no bottom Activity strip");
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: geometry.x + geometry.width / 2,
      y: geometry.y + geometry.height / 2,
    });
    await delay(200);
    assert.equal(
      await evaluate(`${bell}.getAttribute("aria-expanded")`),
      "false",
    );
    assert.ok(
      await evaluate(`${bell}.getAttribute("aria-label").includes("2 unread")`),
    );
    await evaluate(`${bell}.click()`);
    await until(
      () =>
        evaluate(
          '!!document.querySelector(".ge-global-activity-popover[data-open]")',
        ),
      "open activity popover",
    );
    await delay(180);
    const popup = await evaluate(
      `(() => {const p=document.querySelector(".ge-global-activity-popover"); const r=p.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,side:p.dataset.side}})()`,
    );
    assert.ok(
      popup.top >= geometry.bottom - 1 &&
        popup.right <= width &&
        Math.abs(popup.right - geometry.right) <= 8 &&
        popup.bottom <= height,
      "downward right-aligned reachable popover",
    );
    assert.ok(
      await evaluate(`${bell}.getAttribute("aria-label").includes("2 unread")`),
      "opening does not mark read",
    );
    if (activityDir) {
      const image = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(activityDir, `activity-${page}-${layout}.png`),
        Buffer.from(image.data, "base64"),
      );
    }
    await evaluate(
      'Array.from(document.querySelectorAll(".ge-global-activity-popover button")).find(b=>b.textContent.trim()==="Mark all read").click()',
    );
    await until(
      () => evaluate(`!${bell}.querySelector("[data-activity-unread]")`),
      "badge clears after explicit read",
    );
    const after = await evaluate(`${bell}.getBoundingClientRect().left`);
    assert.equal(after, geometry.x, "unread count may not move bell");
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Escape",
      code: "Escape",
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Escape",
      code: "Escape",
    });
    await until(
      () => evaluate(`${bell}.getAttribute("aria-expanded")==="false"`),
      "Escape closes popup",
    );
    console.log("Global activity " + page + "/" + layout + " passed");
  }
  const loadingDir = process.env.GE_LOADING_SCREENSHOTS;
  if (loadingDir) await mkdir(loadingDir, { recursive: true });
  for (const [page, layout, dark, width, height] of [
    ["mywork", "vertical", false, 1440, 900],
    ["repositories", "compact", true, 1024, 768],
    ["repositories", "vertical", false, 1440, 900],
    ["repositories", "horizontal", false, 1440, 900],
    ["all-worktrees", "horizontal", false, 1440, 900],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", {
      url:
        fixture +
        `?docs=1&loading=1&page=${page}&layout=${layout}&dark=${dark ? 1 : 0}`,
    });
    await until(
      () => evaluate('!!document.querySelector("[data-workspace-loading]")'),
      "actual " + page + " loading",
      30000,
    );
    await delay(220);
    const before = await evaluate(
      `(() => {const r=document.querySelector(".gd-desktop-content").getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`,
    );
    assert.ok(
      await evaluate(
        '!!document.querySelector("[data-workspace-loading][aria-busy=true]") && !document.body.innerText.includes("No repositories yet.") && !document.body.innerText.includes("No matching worktrees.") && !document.body.innerText.includes("No open items in this category.")',
      ),
      "unknown results never reported as empty",
    );
    if (loadingDir) {
      const image = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(loadingDir, `workspace-loading-${page}-${layout}.png`),
        Buffer.from(image.data, "base64"),
      );
    }
    await evaluate(
      'window.dispatchEvent(new Event("fixture-release-loading"))',
    );
    await until(
      () => evaluate('!document.querySelector("[data-workspace-loading]")'),
      "settled actual " + page,
      30000,
    );
    const after = await evaluate(
      `(() => {const r=document.querySelector(".gd-desktop-content").getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`,
    );
    assert.deepEqual(after, before, "main workspace geometry stays stable");
    if (page === "repositories") {
      const search = 'document.querySelector(".repositories-search-input")';
      const measureSearch = () =>
        evaluate(
          `(() => {const r=${search}.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`,
        );
      await until(() => evaluate(`!!(${search})`), "real repository filter");
      const initial = await measureSearch();
      await evaluate(`${search}.focus()`);
      await send("Input.insertText", { text: "lantern" });
      await until(
        () =>
          evaluate(
            `${search}.value==="lantern" && !!${search}.getAttribute("aria-activedescendant")`,
          ),
        "selected filtered repository",
      );
      assert.deepEqual(
        await measureSearch(),
        initial,
        "repository search does not shift after typing",
      );
      assert.ok(
        await evaluate(
          `(() => {const e=${search};const h=document.getElementById(e.getAttribute("aria-describedby"));return h?.classList.contains("sr-only") && h.getBoundingClientRect().width<=1 && h.getBoundingClientRect().height<=1 && e.title.includes("Shift+Enter");})()`,
        ),
        "keyboard hint remains in tooltip and accessible description",
      );
      if (loadingDir) {
        const image = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(
          path.join(loadingDir, `repositories-search-typed-${layout}.png`),
          Buffer.from(image.data, "base64"),
        );
      }
      await evaluate(`${search}.select()`);
      await send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: "Backspace",
        code: "Backspace",
        windowsVirtualKeyCode: 8,
        nativeVirtualKeyCode: 8,
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Backspace",
        code: "Backspace",
        windowsVirtualKeyCode: 8,
        nativeVirtualKeyCode: 8,
      });
      await until(
        () => evaluate(`${search}.value===""`),
        "cleared repository filter",
      );
      assert.deepEqual(
        await measureSearch(),
        initial,
        "repository search remains aligned after clearing",
      );
    }

    evidence(
      "GE-APP-009",
      "unknown-loading-not-empty-and-stable-geometry",
      page + "/" + layout,
    );
    if (page === "repositories")
      evidence("GE-REP-003", "search-geometry-stable-on-type-clear", layout);
    console.log("Workspace loading " + page + "/" + layout + " passed");
  }

  // Shared control material uses actual production Settings/Repositories
  // controls. No replacement markup or CSS. Native packaged verification is separate.
  for (const dark of [false, true]) {
    const url =
      fixture +
      `?page=settings&layout=vertical&panel=general&dark=${dark ? 1 : 0}`;
    await send("Page.navigate", { url });
    const toggle = '[data-slot="switch"]:not([data-disabled])';
    await until(
      () =>
        evaluate(
          `location.href === ${JSON.stringify(url)} && !!document.querySelector(${JSON.stringify(toggle)})`,
        ),
      "shared glass switch " + (dark ? "dark" : "light"),
    );
    const read = () =>
      evaluate(`(() => {
        const e = document.querySelector(${JSON.stringify(toggle)});
        const s = getComputedStyle(e);
        const b = e.getBoundingClientRect();
        const ctx=document.createElement("canvas").getContext("2d",{willReadFrequently:true});
        const rgb=(css,under)=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=under;ctx.fillRect(0,0,1,1);ctx.fillStyle=css;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3)};
        const lum=(v)=>v.map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((a,c,i)=>a+c*[.2126,.7152,.0722][i],0);
        const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
        const track=rgb(s.backgroundColor,getComputedStyle(document.documentElement).getPropertyValue("--background").trim());
        const trackCss="rgb("+track.join(",")+")";
        const thumb=rgb(getComputedStyle(e.querySelector('[data-slot="switch-thumb"]')).backgroundColor,trackCss);
        return {checked:e.getAttribute("aria-checked"), contrast:contrast(track,thumb),radius:parseFloat(s.borderTopLeftRadius),
          sheen:s.backgroundImage, shadow:s.boxShadow, focus:e.matches(":focus-visible"),
          w:b.width,h:b.height, filter:s.filter, backdrop:s.backdropFilter};
      })()`);
    const before = await read();
    assert.ok(before.radius >= 7);
    assert.notEqual(before.sheen, "none");
    assert.notEqual(before.shadow, "none");
    assert.equal(before.filter, "none");
    assert.equal(before.backdrop, "none");
    assert.ok(
      before.contrast >= 3,
      "switch thumb contrast " + JSON.stringify(before),
    );
    await evaluate(`document.querySelector(${JSON.stringify(toggle)}).focus()`);
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: " ",
      code: "Space",
      windowsVirtualKeyCode: 32,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: " ",
      code: "Space",
      windowsVirtualKeyCode: 32,
    });
    await until(
      async () => (await read()).checked !== before.checked,
      "switch keyboard toggle",
    );
    const focused = await read();
    assert.equal(focused.w, before.w);
    assert.equal(focused.h, before.h);
    assert.equal(focused.focus, true);
    assert.ok(
      focused.contrast >= 3,
      "switch thumb contrast " + JSON.stringify(focused),
    );
    assert.notEqual(focused.shadow, "none", "keyboard focus ring retained");
    // Restore the draft using the same real keyboard action before navigation.
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: " ",
      code: "Space",
      windowsVirtualKeyCode: 32,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: " ",
      code: "Space",
      windowsVirtualKeyCode: 32,
    });
    await until(
      async () => (await read()).checked === before.checked,
      "switch draft restored",
    );
    await send("Emulation.setEmulatedMedia", {
      features: [
        { name: "prefers-reduced-transparency", value: "reduce" },
        { name: "prefers-reduced-motion", value: "reduce" },
      ],
    });
    if (
      await evaluate(
        'matchMedia("(prefers-reduced-transparency: reduce)").matches',
      )
    ) {
      assert.equal((await read()).sheen, "none");
    }
    assert.equal(
      await evaluate(
        `getComputedStyle(document.querySelector(${JSON.stringify(toggle)})).transitionDuration`,
      ),
      "0s",
    );
    await send("Emulation.setEmulatedMedia", { features: [] });
    const rulesUrl =
      fixture +
      `?page=settings&layout=vertical&panel=automations&dark=${dark ? 1 : 0}`;
    await send("Page.navigate", { url: rulesUrl });
    const checkbox = '[data-slot="checkbox"]:not([data-disabled])';
    await until(
      () =>
        evaluate(
          `location.href === ${JSON.stringify(rulesUrl)} && !!document.querySelector(${JSON.stringify(checkbox)})`,
        ),
      "real automation checkbox",
    );
    const checkPaint = await evaluate(`(() => {
      const e=document.querySelector(${JSON.stringify(checkbox)});
      const s=getComputedStyle(e);
      const bounds=e.getBoundingClientRect();
      return {radii:[s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomLeftRadius,s.borderBottomRightRadius],
        sheen:s.backgroundImage, filter:s.filter, backdrop:s.backdropFilter, w:bounds.width,h:bounds.height};
    })()`);
    assert.ok(
      checkPaint.radii.every((r) => parseFloat(r) > 0),
      "checkbox corners " + JSON.stringify(checkPaint),
    );
    assert.notEqual(checkPaint.sheen, "none");
    assert.equal(checkPaint.filter, "none");
    assert.equal(checkPaint.backdrop, "none");
    assert.ok(checkPaint.w > 0 && checkPaint.h > 0);
    const commandUrl =
      fixture +
      `?page=settings&layout=vertical&panel=commands&dark=${dark ? 1 : 0}`;
    await send("Page.navigate", { url: commandUrl });
    await until(
      () =>
        evaluate(
          `location.href === ${JSON.stringify(commandUrl)} && [...document.querySelectorAll(".gd-desktop-content main button")].some(e=>e.textContent.trim()==="Add command")`,
        ),
      "real command settings",
    );
    await evaluate(
      `[...document.querySelectorAll(".gd-desktop-content main button")].find(e=>e.textContent.trim()==="Add command").click()`,
    );
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[data-slot="dialog-content"][data-open] [data-slot="input"]')`,
        ),
      "real shared dialog input",
    );
    const dialogPaint = await evaluate(`(() => {
      const d=document.querySelector('[data-slot="dialog-content"][data-open]');
      const i=d.querySelector('[data-slot="input"]');
      const ds=getComputedStyle(d),is=getComputedStyle(i);
      return {dialogSheen:ds.backgroundImage,inputSheen:is.backgroundImage,dialogBlur:ds.backdropFilter,inputBlur:is.backdropFilter,filter:ds.filter,radius:parseFloat(ds.borderTopLeftRadius)};
    })()`);
    assert.notEqual(dialogPaint.dialogSheen, "none");
    assert.notEqual(dialogPaint.inputSheen, "none");
    assert.equal(dialogPaint.dialogBlur, "none");
    assert.equal(dialogPaint.inputBlur, "none");
    assert.equal(dialogPaint.filter, "none");
    assert.ok(dialogPaint.radius > 0);
    evidence(
      "GE-APP-007",
      "shared-control-material-and-keyboard",
      dark ? "vertical/dark" : "vertical/light",
    );
    console.log(
      "Shared glass controls " + (dark ? "dark" : "light") + " passed",
    );
  }

  const docsDir = process.env.GE_DESKTOP_DOCS_SCREENSHOT_DIR;
  if (docsDir) {
    await mkdir(docsDir, { recursive: true });
    const settingCases = [
      ["general", "General", "App behavior"],
      ["keyboard", "Keyboard", "Filter shortcuts"],
      ["about", "About", "App version"],
      ["ai", "AI", "AI provider"],
      ["mcp-servers", "MCP servers", "Add server"],
      ["commands", "Slash commands", "Add command"],
      ["automations", "Automations", "On commit"],
      ["agent-integrations", "Agent integrations", "Codex"],
    ];
    async function docsNavigate(query) {
      const url = fixture + query;
      await send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const result = await send("Page.navigate", { url });
      assert.ok(!result.errorText, result.errorText);
      await until(
        () =>
          evaluate(
            `document.fonts.status === "loaded" && location.href === ${JSON.stringify(url)} && !!document.querySelector(".gd-desktop-content")`,
          ),
        `documentation fixture ${query}`,
      );
    }
    async function docsCapture(name) {
      await waitForCompositor(name);
      const screenshot = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      await writeFile(
        path.join(docsDir, name + ".png"),
        Buffer.from(screenshot.data, "base64"),
      );
    }
    for (const [panel, heading, anchor] of settingCases) {
      await docsNavigate(
        `?page=settings&layout=vertical&panel=${panel}&docs=settings`,
      );
      await until(
        () =>
          evaluate(
            `document.querySelector(".gd-desktop-content h1")?.textContent === ${JSON.stringify(heading)} && (document.querySelector(".gd-desktop-content main")?.innerText.includes(${JSON.stringify(anchor)}) || !!document.querySelector('[aria-label="Filter shortcuts"]'))`,
          ),
        `actual ${heading} settings controls`,
      );
      if (panel === "about") {
        await until(
          () =>
            evaluate(
              `document.querySelector(".gd-desktop-content main").innerText.includes("0.15.100") && document.querySelector(".gd-desktop-content main").innerText.includes("git 2.49.0") && document.querySelector(".gd-desktop-content main").innerText.includes("Automatic update check frequency") && [...document.querySelectorAll(".gd-desktop-content main button")].some(e=>e.textContent.trim()==="Check for updates")`,
            ),
          "synthetic tooling and app version loaded",
        );
      }
      if (panel === "agent-integrations") {
        await until(
          () =>
            evaluate(
              `document.querySelector(".gd-desktop-content main").innerText.includes("Claude Code") && [...document.querySelectorAll(".gd-desktop-content main button")].filter(e=>e.textContent.trim()==="Disconnect").length === 2`,
            ),
          "real connected-agent controls",
        );
      }
      if (panel === "commands") {
        await evaluate(
          `[...document.querySelectorAll(".gd-desktop-content main button")].find(e=>e.textContent.trim()==="Add command")?.click()`,
        );
        await until(
          () => evaluate(`!!document.querySelector('[role="dialog"]')`),
          "actual Add command dialog",
        );
      }
      await docsCapture(`settings-${panel}`);
    }
    await docsNavigate("?page=repositories&layout=compact&docs=flyout");
    await until(
      () =>
        evaluate(
          `!!document.querySelector('.work-queue-flyout-anchor') && !!document.querySelector('ul[aria-label="All worktrees"]')`,
        ),
      "actual compact queue anchor and repository data",
    );
    const point = await evaluate(
      `(() => { const r=document.querySelector('.work-queue-flyout-anchor').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[role="menu"][aria-label="Work queues"]') && document.querySelector('[role="menu"][aria-label="Work queues"]').textContent.includes("My Merge Requests")`,
        ),
      "actual queue hover flyout",
    );
    await docsCapture("vertical-tabs-my-works-flyout");
    await docsNavigate("?page=repositories&layout=vertical&docs=autoscan");
    await until(
      () =>
        evaluate(
          `!![...document.querySelectorAll("button")].find(e=>e.textContent.trim()==="Auto Scan")`,
        ),
      "actual Auto Scan button",
    );
    await evaluate(
      `[...document.querySelectorAll("button")].find(e=>e.textContent.trim()==="Auto Scan").click()`,
    );
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[role="dialog"]') && document.querySelector('[role="dialog"]').textContent.includes("design-tokens") && document.querySelector('[role="dialog"]').textContent.includes("sample-service")`,
        ),
      "actual scan results from synthetic folder",
    );
    await docsCapture("repository-auto-scan");
    await docsNavigate(
      "?page=settings&layout=vertical&panel=keyboard&docs=shortcuts",
    );
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[role="dialog"]') && document.querySelector('[role="dialog"]').textContent.includes("Quick navigation")`,
        ),
      "actual shortcut reference overlay",
    );
    await docsCapture("shortcuts-readable");
  }
} finally {
  // Closing the websocket/terminating the process is asynchronous. Chromium
  // may still write its profile after the screenshot is saved, producing an
  // ENOTEMPTY race on rm. Ask it to close, then bound each fallback and wait
  // for an actual process exit before deleting its isolated profile.
  const exited = () =>
    !chrome ||
    chrome.pid === undefined ||
    chrome.exitCode !== null ||
    chrome.signalCode !== null;
  async function waitForChromeExit(timeout) {
    if (exited()) return true;
    return new Promise((resolve) => {
      const finish = (success) => {
        clearTimeout(timer);
        chrome.removeListener("exit", onExit);
        resolve(success);
      };
      const onExit = () => finish(true);
      const timer = setTimeout(() => finish(exited()), timeout);
      chrome.once("exit", onExit);
    });
  }
  try {
    if (!exited()) {
      if (socket?.readyState === WebSocket.OPEN) {
        // No request entry: the response is optional, and the process exit is
        // the completion signal even if Browser.close disconnects the socket.
        socket.send(
          JSON.stringify({
            id: Number.MAX_SAFE_INTEGER,
            method: "Browser.close",
          }),
        );
        await waitForChromeExit(3000);
      }
      if (!exited()) {
        chrome.kill("SIGTERM");
        await waitForChromeExit(3000);
      }
      if (!exited()) {
        chrome.kill("SIGKILL");
        assert.ok(
          await waitForChromeExit(3000),
          "Chromium failed to exit during fixture cleanup",
        );
      }
    }
  } finally {
    socket?.close();
    server?.closeAllConnections();
    await new Promise((resolve) =>
      server ? server.close(resolve) : resolve(),
    );
  }
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 200,
  });
}
