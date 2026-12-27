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
  contrastProbe,
  verifyGlassMove,
  verifyPopup,
} from "../glass-motion-probe.mjs";
import {
  assertSemanticDiff,
  assertThemeGeometry,
  BASE_THEME_MATRIX,
  DARK_MATRIX,
  diffSemanticProbe,
  FULL_THEME_MATRIX,
  neutralSurfaceProbe,
  themeGeometryProbe,
} from "../theme-surface-probe.mjs";
import { verifyBranchStashJourney } from "./branch-stash-journey.mjs";
import { verifyLocalCompareJourney } from "./compare-journey.mjs";
import { verifyRepoExactDiffJourney } from "./exact-diff-journey.mjs";
import { verifyFollowJourney } from "./follow-journey.mjs";
import { verifyGitHistoryJourney } from "./history-journey.mjs";
import { verifySyncJourney } from "./sync-journey.mjs";
import { verifyWorktreeCreateJourney } from "./worktree-create-journey.mjs";

// Partial evidence only, emitted after actual renderer assertions settle.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-apple-repo-"));
const savedDist = process.env.APPLE_REPO_FIXTURE_DIST;
const dist = savedDist ? path.resolve(savedDist) : path.join(scratch, "dist");
const keepBuild = process.env.APPLE_REPO_KEEP_BUILD === "1";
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
  if (process.env.APPLE_REPO_REUSE === "1") {
    assert.ok(savedDist, "APPLE_REPO_REUSE needs APPLE_REPO_FIXTURE_DIST");
    await readFile(path.join(dist, "test/apple-repo-browser/fixture.html"));
  } else {
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: !savedDist,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve("test/apple-repo-browser/fixture.html"),
        },
      },
    });
    if (savedDist) console.log("Saved repository fixture build: " + dist);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/fixture.html`;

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

  for (const [layout, palette, width] of [
    ["vertical", "light", 1440],
    ["compact", "dark", 1024],
    ["horizontal", "dark", 1440],
  ]) {
    const url =
      fixture + `?docs=1&mode=changes&layout=${layout}&palette=${palette}`;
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
          `location.href===${JSON.stringify(url)} && !!document.querySelector('[data-glass-group="repo"][data-glass-ready]') && !!document.querySelector('[data-docs-repo-tab="changes"]')`,
        ),
      "Repo glass fixture",
      30000,
    );
    const make = (label) =>
      evaluate(
        `(()=>{let t=[...document.querySelectorAll('.ge-repo-segment')].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!t)return null;return t.id;})()`,
      );
    const pullsId = await make("Merge Requests"),
      worktreeId = await make("Worktrees"),
      changesId = await make("Changes");
    const selector = (id) => `[id="${id}"]`;
    for (const [id, name] of [
      [pullsId, "pulls"],
      [worktreeId, "worktrees"],
      [changesId, "changes"],
    ]) {
      assert.ok(id);
      await verifyGlassMove({
        evaluate,
        send,
        until,
        group: "repo",
        selector: selector(id),
        active: ".ge-repo-segment[data-active]",
        target: selector(id),
        name: `repo-${name}-${layout}-${palette}`,
      });
      evidence(
        "GE-APP-007",
        "repo-tab-liquid-glass-transition",
        `${layout}/${palette}/${name}`,
      );
      if (name === "worktrees") {
        await until(
          () =>
            evaluate(
              `[...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="New worktree")`,
            ),
          "actual worktree dialog trigger",
        );
        await evaluate(
          `[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="New worktree").click()`,
        );
        await verifyPopup({
          evaluate,
          send,
          until,
          selector: '[data-slot="dialog-content"]',
          name: `dialog-${layout}-${palette}`,
        });
        await until(
          () => evaluate('!!document.querySelector("#wt-base")'),
          "worktree base select",
        );
        const baseTrigger = await evaluate(
          `(()=>{const r=document.querySelector("#wt-base").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`,
        );
        await send("Input.dispatchMouseEvent", {
          type: "mousePressed",
          button: "left",
          clickCount: 1,
          ...baseTrigger,
        });
        await send("Input.dispatchMouseEvent", {
          type: "mouseReleased",
          button: "left",
          clickCount: 1,
          ...baseTrigger,
        });
        await verifyPopup({
          evaluate,
          send,
          until,
          selector: '[data-slot="select-content"]',
          name: `stacked-select-${layout}-${palette}`,
        });
        const esc = async () => {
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
        };
        await esc();
        await until(
          () =>
            evaluate(
              `document.querySelector("#wt-base")?.getAttribute("aria-expanded")==="false" && !!document.querySelector('[data-slot="dialog-content"][data-open]') && !document.querySelector('[data-slot="select-content"][data-open]')`,
            ),
          "stack closes just select",
        );
        const exiting = await evaluate(
          `(()=>{const e=document.querySelector('[data-slot="select-content"]');if(!e)return {hit:false,duration:0};const r=e.getBoundingClientRect();const s=getComputedStyle(e);const duration=parseFloat(s.animationDuration)*(s.animationDuration.endsWith("ms")?1:1000);return {hit:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),duration};})()`,
        );
        assert.ok(
          !exiting.hit,
          "closed nested select stops intercepting immediately",
        );
        assert.ok(exiting.duration <= 120, JSON.stringify(exiting));
        // Wall-clock sleeps race with the first actual compositor frame on
        // busy CI. Assert the closed geometry when the real exit completes,
        // keeping a bounded timeout and the separate immediate hit check.
        await until(
          () =>
            evaluate(
              `(()=>{const e=document.querySelector('[data-slot="select-content"]');if(!e)return true;const s=getComputedStyle(e);const r=e.getBoundingClientRect();return (s.display==="none"||s.visibility==="hidden"||Number(s.opacity)===0||r.width===0||r.height===0||!!e.closest("[hidden]")) && !e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()`,
            ),
          "closed nested select is not visible or hit-testable",
          500,
        );
        await esc();
        await until(
          () =>
            evaluate(
              `!document.querySelector('[data-slot="dialog-content"][data-open]')`,
            ),
          "dialog dismissed",
        );
        evidence(
          "GE-APP-005",
          "nested-dialog-select-escape-pointer-release",
          `${layout}/${palette}`,
        );
      }
    }
  }
  // A distinct isolated navigation exercises actual Stage/Unstage/Commit
  // controls. Only fixture transport responses are synthetic; not React
  // state mutations or manufactured DOM. CDP sends real mouse and key input.
  for (const [width, palette] of [
    [1440, "light"],
    [1024, "dark"],
  ]) {
    const url =
      fixture +
      "?mode=changes&git-mutation=1&palette=" +
      palette +
      (palette === "dark" ? "&dark=1" : "");
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    const target = "src/navigation/resolve.ts";
    const other = "src/navigation/source-map.ts";
    const selector = (state, name) =>
      "[data-row=" + JSON.stringify(state + ":" + name) + "]";
    const row = (state, name) =>
      `!!document.querySelector(${JSON.stringify(selector(state, name))})`;
    const trace = () =>
      evaluate(
        'JSON.parse(document.documentElement.dataset.fixtureGitMutations ?? "[]")',
      );
    const checkTrace = async (commands) => {
      const observed = await trace();
      assert.deepEqual(
        observed.map((x) => x.command),
        commands,
      );
      for (const entry of observed) {
        assert.equal(
          entry.payload.repoPath,
          "/synthetic/orbit-ui/.worktrees/nav",
        );
        if (entry.command !== "git_commit")
          assert.deepEqual(entry.payload.paths, [":(literal)" + target]);
      }
      return observed;
    };
    const actualClick = async (css, text) => {
      const point = await until(
        () =>
          evaluate(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(css)})];
        const elem = nodes.find(e => ${text ? "e.innerText.trim() === " + JSON.stringify(text) : "true"} && !e.disabled && e.getAttribute("aria-disabled") !== "true");
        if(!elem) return null;
        elem.scrollIntoView({block:"nearest",inline:"nearest"});
        const r=elem.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
        const hit=document.elementFromPoint(x,y);
        return r.width>0 && r.height>0 && hit && elem.contains(hit) ? {x,y} : null;
      })()`),
        "visible actionable " + css + (text || ""),
      );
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
    };
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)}&&${row("unstaged", target)}&&${row("unstaged", other)}`,
        ),
      "both actual changed files",
    );
    await checkTrace([]);
    await actualClick(selector("unstaged", target));
    await actualClick(
      "button[aria-label=" + JSON.stringify("Stage " + target) + "]",
    );
    await until(
      () =>
        evaluate(
          `${row("staged", target)}&&! ${row("unstaged", target)}&&${row("unstaged", other)}`,
        ),
      "correct staged row and untouched second file",
    );
    await checkTrace(["git_stage"]);
    await actualClick(selector("staged", target));
    await actualClick(
      "button[aria-label=" + JSON.stringify("Unstage " + target) + "]",
    );
    await until(
      () =>
        evaluate(
          `${row("unstaged", target)}&&!${row("staged", target)}&&${row("unstaged", other)}`,
        ),
      "correct restored unstaged row",
    );
    await checkTrace(["git_stage", "git_unstage"]);
    await actualClick(selector("unstaged", target));
    await actualClick(
      "button[aria-label=" + JSON.stringify("Stage " + target) + "]",
    );
    await until(() => evaluate(row("staged", target)), "exact restaged row");
    const form = 'section[aria-label="Commit form"]';
    await actualClick(form + ' button[aria-label="Commit"]');
    const title = form + ' input[placeholder="Commit title"]';
    await actualClick(title);
    await send("Input.insertText", { text: "E2E fixture commit" });
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(title)})?.value==="E2E fixture commit"`,
        ),
      "actual commit title entered",
    );
    await checkTrace(["git_stage", "git_unstage", "git_stage"]);
    await actualClick(form + " button", "Commit (1) to feat/nav");
    await until(
      () =>
        evaluate(
          `!${row("staged", target)}&&!${row("unstaged", target)}&&${row("unstaged", other)}&&document.querySelector(${JSON.stringify(title)})?.value===""`,
        ),
      "actual committed file removed while unrelated file remains and draft clears",
    );
    const committedTrace = await checkTrace([
      "git_stage",
      "git_unstage",
      "git_stage",
      "git_commit",
    ]);
    assert.deepEqual(committedTrace[3].payload, {
      repoPath: "/synthetic/orbit-ui/.worktrees/nav",
      title: "E2E fixture commit",
      body: null,
      amend: false,
      expectedHead: null,
      expectedBranch: null,
    });
    evidence(
      "GE-GIT-001",
      "real-renderer-stage-unstage-commit-exact-wire-unrelated-file",
      width + "/" + palette,
    );
  }
  const output = process.env.APPLE_REPO_SCREENSHOT_DIR;
  if (output) await mkdir(output, { recursive: true });
  const expected = {
    tags: ".ge-tag-grid",
    pulls: 'button[data-row^="remote:"] .repo-pr-columns',
    worktrees: ".ge-worktree-row",
    history: ".ge-history-row",
  };
  for (const mode of Object.keys(expected)) {
    for (const width of [1440, 1024]) {
      const url = fixture + "?mode=" + mode;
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
            `location.href === ${JSON.stringify(url)} && document.fonts?.status === "loaded" && !!document.querySelector(${JSON.stringify(expected[mode])})`,
          ),
        mode + " rows",
      );
      const geometry = await evaluate(`(() => {
        const rect = el => {
          const r = el.getBoundingClientRect();
          return {x: r.x, y:r.y, width:r.width, height:r.height, right:r.right,bottom:r.bottom};
        };
        const toolbar = document.querySelector(".ge-repo-toolbar");
        const list = document.querySelector(${JSON.stringify(expected[mode])});
        return {
          viewport: document.documentElement.clientWidth,
          pageScroll: document.documentElement.scrollWidth,
          toolbar: rect(toolbar), row: rect(list),
          rowCount: document.querySelectorAll(${JSON.stringify(expected[mode])}).length,
        };
      })()`);
      console.log(JSON.stringify({ mode, width, ...geometry }));
      if (output) {
        const shot = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(
          path.join(output, mode + "-" + width + ".png"),
          Buffer.from(shot.data, "base64"),
        );
      }
      assert.ok(geometry.pageScroll <= width + 1, "outer page overflow");
      assert.ok(
        geometry.toolbar.height <= 45,
        "repository actions must stay in one compact row",
      );
      assert.ok(
        geometry.rowCount > 0 && geometry.row.y >= geometry.toolbar.bottom,
        "row visible below toolbar",
      );
      assert.ok(geometry.row.right <= width + 2, "row must fit its viewport");
      evidence(
        "GE-APP-007",
        "repo-compact-toolbar-and-viewport-fit",
        `${mode}/${width}`,
      );
    }
  }
  // Long real table must load on scroll, not present a Show more button.
  const pagingUrl = fixture + "?mode=worktrees&paging=1";
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 768,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url: pagingUrl });
  await until(
    () =>
      evaluate(
        "location.href === " +
          JSON.stringify(pagingUrl) +
          ' && document.querySelectorAll("[data-worktree-table-scroll] li").length >= 8',
      ),
    "initial worktree page",
  );
  const initialWorktreeRows = await evaluate(
    'document.querySelectorAll("[data-worktree-table-scroll] li").length',
  );
  assert.ok(initialWorktreeRows < 21);
  assert.ok(
    await evaluate(
      '!Array.from(document.querySelectorAll("button")).some(b => b.textContent.trim() === "Show more worktrees")',
    ),
  );
  await evaluate(
    'document.querySelector("[data-worktree-table-scroll]").scrollTop = document.querySelector("[data-worktree-table-scroll]").scrollHeight',
  );
  await until(
    () =>
      evaluate(
        'document.querySelectorAll("[data-worktree-table-scroll] li").length > ' +
          initialWorktreeRows,
      ),
    "automatic load next worktree batch",
  );
  evidence("GE-WT-002", "worktree-list-loads-next-batch-on-scroll", "1440/768");
  // Explicit docs-only captures; never change the normal geometry gate.
  const confirmationOutput = process.env.GE_TITLEBAR_CONFIRM_DIR;
  if (confirmationOutput) {
    await mkdir(confirmationOutput, { recursive: true });
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    for (const layout of ["vertical", "compact"]) {
      for (const mode of ["pulls", "worktrees", "tags", "history", "changes"]) {
        const url =
          fixture +
          `?docs=1&mode=${mode}&layout=${layout}` +
          (process.env.GE_REFERENCE_PALETTE
            ? `&palette=${process.env.GE_REFERENCE_PALETTE}`
            : "");
        const selector =
          mode === "changes" ? "[data-diff-file-path]" : expected[mode];
        await send("Page.navigate", { url });
        await until(
          () =>
            evaluate(
              `location.href === ${JSON.stringify(url)} && document.fonts.status === "loaded" && document.documentElement?.dataset.docsOpenApplied === "true" && document.querySelector("[data-docs-repo-tab]")?.dataset.docsRepoTab === ${JSON.stringify(mode)} && !!document.querySelector(${JSON.stringify(selector)}) && !!document.querySelector(".work-titlebar-workspace-host .ge-repo-toolbar")`,
            ),
          "confirmation " + mode + " " + layout,
          30000,
        );
        if (mode === "history") {
          await evaluate('document.querySelector(".ge-history-row").click()');
          await until(
            () =>
              evaluate(
                '!!document.querySelector(".ge-history-overview .ge-history-file")',
              ),
            "selected commit overview",
          );
        }
        await delay(300);
        const alignment = await evaluate(
          `(() => {const content=document.querySelector(".gd-desktop-content").getBoundingClientRect(); const nav=document.querySelector(".work-titlebar-workspace-host .ge-repo-toolbar").getBoundingClientRect(); return {start:content.left+8, nav:nav.left, title:document.querySelector(".work-vertical-chrome-title").textContent}; })()`,
        );
        assert.ok(
          Math.abs(alignment.start - alignment.nav) <= 1,
          JSON.stringify(alignment),
        );
        assert.equal(alignment.title, "");
        if (mode === "changes")
          assertSemanticDiff(assert, await evaluate(diffSemanticProbe));
        const shot = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(
          path.join(confirmationOutput, `repo-${mode}-${layout}.png`),
          Buffer.from(shot.data, "base64"),
        );
      }
    }
  }

  // The Activity bell is global chrome, not another repository action. In
  // the repo document shell it must occur only once and stay reachable even
  // with an empty inbox, without an extra row below the work area.
  const activityOutput = process.env.GE_ACTIVITY_DOCK_SCREENSHOT_DIR;
  if (activityOutput) await mkdir(activityOutput, { recursive: true });
  for (const [layout, width, height] of [
    ["vertical", 1440, 900],
    ["compact", 1024, 768],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", {
      url: fixture + `?docs=1&mode=changes&layout=${layout}`,
    });
    await until(
      () =>
        evaluate(
          '!!document.querySelector("[data-global-activity]") && document.documentElement.dataset.docsOpenApplied==="true"',
        ),
      "repository global activity bell",
    );
    await until(
      () =>
        evaluate(
          `(() => {const b=document.querySelector("[data-global-activity]");const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()`,
        ),
      "reachable repository bell after view transition",
    );
    const check = await evaluate(`(() => {
      const b=document.querySelector("[data-global-activity]");
      const k=b.parentElement.querySelector('button[aria-label="Keyboard shortcuts"]');
      const r=b.getBoundingClientRect(); const kr=k.getBoundingClientRect();
      return {count:document.querySelectorAll("[data-global-activity]").length, inRepo:!!document.querySelector(".ge-repo-toolbar [data-global-activity]"), badge:!!b.querySelector("[data-activity-unread]"), hit:b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)), gap:kr.left-r.right, y:r.top, ky:kr.top};
    })()`);
    assert.ok(
      check.count === 1 &&
        !check.inRepo &&
        !check.badge &&
        check.hit &&
        check.gap >= 0 &&
        check.gap <= 8 &&
        Math.abs(check.y - check.ky) <= 3,
      "single reachable global bell outside repository toolbar",
    );
    await evaluate('document.querySelector("[data-global-activity]").click()');
    await until(
      () =>
        evaluate(
          `document.querySelector(".ge-global-activity-popover")?.textContent.includes("You're all caught up")`,
        ),
      "empty repository activity popup",
    );
    if (activityOutput) {
      await delay(180);
      const image = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(activityOutput, `activity-repository-${layout}.png`),
        Buffer.from(image.data, "base64"),
      );
    }
    evidence(
      "GE-MY-007",
      "repo-single-global-activity-and-empty-popover",
      layout,
    );
    console.log("Repository global activity " + layout + " passed");
  }
  // Large titlebar, history and file tree panels must remain neutral even
  // when a white-workspace palette carries a colored floating sidebar.
  const themeShots = process.env.GE_THEME_MATRIX_DIR;
  if (themeShots) await mkdir(themeShots, { recursive: true });
  for (const layout of ["vertical", "compact"]) {
    for (const mode of ["history", "changes"]) {
      const selectors = [
        ".work-titlebar-tabs",
        ".ge-repo-toolbar",
        ".gd-desktop-content",
        ".ge-repo-list-pane",
      ];
      const baselines = new Map();
      for (const palette of layout === "compact" && mode === "changes"
        ? FULL_THEME_MATRIX
        : BASE_THEME_MATRIX) {
        const url =
          fixture + `?docs=1&mode=${mode}&layout=${layout}&palette=${palette}`;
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
              `location.href === ${JSON.stringify(url)} && document.documentElement?.dataset.theme === ${JSON.stringify(palette)} && document.documentElement?.dataset.docsOpenApplied === "true" && !!document.querySelector('.ge-repo-list-pane') && !!document.querySelector(${JSON.stringify(mode === "history" ? ".ge-history-row" : "[data-diff-file-path]")})`,
            ),
          "repo theme " + mode,
        );
        await delay(300);
        const observed = await evaluate(neutralSurfaceProbe(selectors));
        const scheme = DARK_MATRIX.includes(palette) ? "dark" : "light";
        if (!baselines.has(scheme)) baselines.set(scheme, observed);
        else if (palette !== "slate")
          assert.deepEqual(
            observed,
            baselines.get(scheme),
            mode + " neutral chrome " + palette,
          );
        assertThemeGeometry(
          assert,
          await evaluate(themeGeometryProbe(selectors, palette)),
          palette,
        );
        const contrast = await until(
          () => evaluate(contrastProbe),
          "actual Repo workspace contrast " + palette,
        );
        assert.ok(
          contrast.active >= 4.5 &&
            contrast.moving >= 4.5 &&
            contrast.idle >= 4.5,
          JSON.stringify(contrast),
        );
        if (mode === "changes")
          assertSemanticDiff(assert, await evaluate(diffSemanticProbe));
        evidence(
          "GE-APP-007",
          "repo-rendered-theme-neutral-contrast-diff-geometry",
          layout + "/" + mode + "/" + palette,
        );
        if (palette === "light-white")
          evidence(
            "GE-APP-007",
            "repo-neutral-surface-across-light-palettes",
            `${layout}/${mode}`,
          );
        if (themeShots && palette === "light-white") {
          const image = await send("Page.captureScreenshot", { format: "png" });
          await writeFile(
            path.join(themeShots, `repo-${mode}-${layout}-${palette}.png`),
            Buffer.from(image.data, "base64"),
          );
        }
      }
    }
  }
  const loadingDir = process.env.GE_LOADING_SCREENSHOTS;
  if (loadingDir) await mkdir(loadingDir, { recursive: true });
  for (const [mode, layout, width, height] of [
    ["changes", "vertical", 1440, 900],
    ["pulls", "compact", 1024, 768],
    ["worktrees", "vertical", 1440, 900],
    ["tags", "compact", 1024, 768],
    ["history", "vertical", 1440, 900],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", {
      url: fixture + `?docs=1&loading=1&mode=${mode}&layout=${layout}`,
    });
    await until(
      () => evaluate('!!document.querySelector("[data-workspace-loading]")'),
      "actual repo " + mode + " loading",
      30000,
    );
    await delay(220);
    const before = await evaluate(
      `(() => {const r=document.querySelector(".ge-repo-toolbar").getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`,
    );
    assert.ok(
      await evaluate(
        '!!document.querySelector("[data-workspace-loading][aria-busy=true]") && !document.body.innerText.includes("No matching worktrees.") && !document.body.innerText.includes("No local changes")',
      ),
      "no false empty while pending",
    );
    if (loadingDir) {
      const image = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(loadingDir, `repo-loading-${mode}-${layout}.png`),
        Buffer.from(image.data, "base64"),
      );
    }
    await evaluate(
      'window.dispatchEvent(new Event("fixture-release-loading"))',
    );
    await until(
      () => evaluate('!document.querySelector("[data-workspace-loading]")'),
      "settled repo " + mode,
      30000,
    );
    const after = await evaluate(
      `(() => {const r=document.querySelector(".ge-repo-toolbar").getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`,
    );
    assert.ok(
      Math.abs(after.x - before.x) <= 2 &&
        Math.abs(after.y - before.y) <= 1 &&
        Math.abs(after.h - before.h) <= 1,
      "repository toolbar aligned through load",
    );
    evidence(
      "GE-APP-009",
      "repo-loading-no-false-empty-stable-toolbar",
      `${mode}/${layout}`,
    );
    console.log("Repo loading " + mode + "/" + layout + " passed");
  }
  await verifyFollowJourney({ fixture, send, evaluate, until, evidence });
  await verifyGitHistoryJourney({ fixture, send, evaluate, until, evidence });
  await verifyRepoExactDiffJourney({
    fixture,
    send,
    evaluate,
    until,
    evidence,
  });
  await verifyLocalCompareJourney({ fixture, send, evaluate, until, evidence });
  await verifySyncJourney({ fixture, send, evaluate, until, evidence });
  await verifyBranchStashJourney({ fixture, send, evaluate, until, evidence });
  await verifyWorktreeCreateJourney({
    fixture,
    send,
    evaluate,
    until,
    evidence,
  });
  const docsOutput = process.env.APPLE_REPO_DOCS_DIR;
  if (docsOutput) {
    await mkdir(docsOutput, { recursive: true });
    async function untilDocs(fn, what, timeout = 20000) {
      try {
        return await until(fn, what, timeout);
      } catch (error) {
        const state = await evaluate(`(() => {
          const main = document.querySelector("[data-docs-repo-tab]");
          return {
            title: document.title,
            location: location.href,
            openApplied: document.documentElement?.dataset.docsOpenApplied,
            tab: main?.dataset.docsRepoTab,
            selectedFile: main?.dataset.docsSelectedFile,
            selectedCommit: main?.dataset.docsSelectedCommit,
            diffFile: document.querySelector("[data-diff-file-path]")?.getAttribute("data-diff-file-path"),
            follow: document.querySelector("[data-agent-follow-highlight]")?.textContent,
            summary: document.querySelector("summary[data-agent-follow-control]")?.textContent,
            body: document.body?.innerText.slice(0, 500),
          };
        })()`).catch(() => null);
        console.error("Docs capture state:", JSON.stringify(state));
        throw error;
      }
    }
    const capture = async (name) => {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(docsOutput, name + ".png"),
        Buffer.from(shot.data, "base64"),
      );
    };
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    for (const mode of ["pulls", "worktrees", "tags", "history", "changes"]) {
      const selector =
        mode === "changes" ? "[data-diff-file-path]" : expected[mode];
      const url = fixture + "?docs=1&mode=" + mode;
      await send("Page.navigate", { url });
      await untilDocs(
        () =>
          evaluate(
            `location.href === ${JSON.stringify(url)} && document.fonts?.status === "loaded" && document.documentElement?.dataset.docsOpenApplied === "true" && document.querySelector("[data-docs-repo-tab]")?.dataset.docsRepoTab === ${JSON.stringify(mode)} && !!document.querySelector(${JSON.stringify(selector)})`,
          ),
        "docs " + mode,
      );
      if (mode === "history") {
        await evaluate('document.querySelector(".ge-history-row").click()');
        await untilDocs(
          () =>
            evaluate(
              '!!document.querySelector(".ge-history-overview .ge-history-file")',
            ),
          "selected commit overview",
        );
      }
      if (mode === "changes") {
        // Before opening activity, wait for the landed selection, its actual
        // rendered diff, and the asynchronous agent query's summary.
        await untilDocs(
          () =>
            evaluate(
              `document.querySelector("[data-docs-selected-file]")?.dataset.docsSelectedFile === "src/navigation/source-map.ts" && !!document.querySelector('[data-diff-file-path="src/navigation/source-map.ts"]') && !!document.querySelector("summary[data-agent-follow-control]")`,
            ),
          "landed file and activity summary",
        );
        await evaluate(
          'document.querySelector("summary[data-agent-follow-control]").click()',
        );
        await untilDocs(
          () =>
            evaluate(
              '!!document.querySelector("[data-agent-follow-control][aria-checked=true]")',
            ),
          "follow enabled",
        );
        // Allow the real diff and agent activity initial state to settle.
        await delay(350);
      }
      await capture("repo-" + mode);
      if (mode === "history") {
        await evaluate(
          'document.querySelector(".ge-history-overview button.ge-history-file").click()',
        );
        await untilDocs(
          () =>
            evaluate('!!document.querySelector("[data-mr-review-scroller]")'),
          "selected commit diff",
        );
        await capture("repo-history-changes");
      }
      if (mode === "changes") {
        for (const [index, file] of [
          "src/navigation/resolve.ts",
          "src/navigation/source-map.ts",
        ].entries()) {
          await evaluate(
            `window.dispatchEvent(new CustomEvent("docs-confirm-edit", {detail: ${JSON.stringify(file)}}))`,
          );
          await untilDocs(
            () =>
              evaluate(
                `document.querySelector("[data-agent-follow-highlight]")?.textContent.includes(${JSON.stringify(file.split("/").at(-1))}) && !!document.querySelector('[data-diff-file-path="' + ${JSON.stringify(file)} + '"]') && !!document.querySelector("[data-agent-follow-lines]")`,
              ),
            "confirmed follow " + file,
            15000,
          );
          await capture("repo-follow-" + (index + 1));
          // The production hook holds each highlight for 2500ms before
          // opening its queued successor. Don't inject a shorter fake hold.
          await delay(2600);
        }
        // Capture the actual Tools launcher only after the Follow Latest
        // sequence: pointer input intentionally interrupts active following.
        const toolTrigger = await untilDocs(
          () =>
            evaluate(`(() => {
            const button = document.querySelector('button[aria-label="Repository tools"]');
            const rect = button?.getBoundingClientRect();
            return rect?.width > 0 && rect?.height > 0
              ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
              : null;
          })()`),
          "Repository Tools trigger",
        );
        await send("Input.dispatchMouseEvent", {
          type: "mousePressed",
          ...toolTrigger,
          button: "left",
          clickCount: 1,
        });
        await send("Input.dispatchMouseEvent", {
          type: "mouseReleased",
          ...toolTrigger,
          button: "left",
          clickCount: 1,
        });
        await untilDocs(
          () =>
            evaluate(`(() => {
            const menu = document.querySelector('[role="menu"][aria-label="Repository tools"]');
            if (!menu?.getBoundingClientRect().height) return false;
            const text = menu.innerText;
            return !!menu.querySelector('input[aria-label="Find a tool"]')
              && !!menu.querySelector('[aria-label="Customize Tabs"]')
              && text.includes("View history")
              && text.includes("Open in terminal")
              && (text.includes("Show in Explorer") || [...menu.querySelectorAll('[role="menuitem"]')].some(
                (item) => item.innerText.trim().startsWith("Open in ") && item.innerText.trim() !== "Open in terminal",
              ));
          })()`),
          "Repository Tools menu actions",
        );
        await delay(250);
        await capture("repo-changes-tools");
      }
    }
  }
  // Production detached window chrome hosts the document toolbar itself,
  // not a second row beneath it. macOS reservation and native-decoration
  // variant both keep the far-right dock button reachable at minimum width.
  const detachedShots = process.env.GE_DETACHED_REPO_SHOTS;
  if (detachedShots) await mkdir(detachedShots, { recursive: true });
  for (const [platform, width] of [
    ["mac", 1440],
    ["mac", 640],
    ["native", 1024],
  ]) {
    const url =
      fixture + "?mode=changes&docs=1&detached=1&platform=" + platform;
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
          `location.href === ${JSON.stringify(url)} && !!document.querySelector('.detached-window-toolbar-host .ge-repo-toolbar') && document.querySelector(".ge-repo-detail-pane")?.innerText.includes("candidate")`,
        ),
      "detached toolbar and code",
    );
    // Navigation may have mounted the toolbar while a transient overlay or
    // font/layout transition is still painting. Check the real pointer target
    // after it becomes reachable; retain the same geometry assertions below.
    await until(
      () =>
        evaluate(`(() => {
      const dock = document.querySelector('button[aria-label="Move to Main Window"]');
      if (!dock) return false;
      const r = dock.getBoundingClientRect();
      return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest("button") === dock;
    })()`),
      "detached dock pointer reachability",
    );
    const geometry = await evaluate(`(() => {
      const frame = document.querySelector('.detached-window-chrome');
      const toolbar = frame.querySelector(".ge-repo-toolbar");
      const dock = frame.querySelector('button[aria-label="Move to Main Window"]');
      const drag = frame.querySelector('.detached-window-drag-region');
      const reserve = frame.querySelector('.detached-window-native-reservation');
      const code = document.querySelector(".ge-repo-detail-pane");
      const a=frame.getBoundingClientRect(), b=toolbar.getBoundingClientRect(),
        c=dock.getBoundingClientRect(), d=drag.getBoundingClientRect(),
        e=reserve.getBoundingClientRect(), f=code.getBoundingClientRect();
      return { header:a.height, toolbar:b.height, toolbarY:b.y, dockY:c.y, dockRight:c.right,
        dragWidth:d.width, reserveWidth:e.width, codeTop:f.y, scroll:document.documentElement.scrollWidth,
        codeHeight:f.height, dockReachable:document.elementFromPoint(c.x+c.width/2,c.y+c.height/2)?.closest("button")===dock };
    })()`);
    assert.ok(
      geometry.header <= 40 &&
        geometry.toolbar <= 38 &&
        geometry.toolbarY < 8 &&
        geometry.dockY < 12 &&
        geometry.dockRight <= width + 1 &&
        geometry.dockReachable &&
        geometry.dragWidth >= 14 &&
        geometry.reserveWidth === (platform === "mac" ? 76 : 0) &&
        geometry.codeTop < 128 &&
        geometry.codeHeight > 600 &&
        geometry.scroll <= width + 1,
      JSON.stringify({ platform, width, geometry }),
    );
    if (detachedShots && width === 1440) {
      await evaluate("document.fonts.ready.then(() => true)");
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(detachedShots, "detached-repo.png"),
        Buffer.from(shot.data, "base64"),
      );
    }
    await evaluate(
      `document.querySelector('button[aria-label="Move to Main Window"]').click()`,
    );
    await until(
      () =>
        evaluate("document.documentElement.dataset.fixtureDocked === 'true'"),
      "dock action",
    );
    evidence(
      "GE-APP-006",
      "detached-repo-compact-frame-and-dock-action",
      `${platform}/${width}`,
    );
    console.log("Detached repo", platform, width, geometry);
  }
  console.log("Repository workbench browser geometry passed.");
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
  if (keepBuild && !savedDist)
    console.log("Retained repository fixture build at " + dist);
  else
    await rm(scratch, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 150,
    });
}
