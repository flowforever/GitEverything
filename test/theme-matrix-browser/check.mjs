// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  DARK_THEMES,
  DEFAULT_THEME_PREFERENCES,
  hostThemeResources,
  LIGHT_THEMES,
} from "../../src/lib/extensions/appearance-theme-resources.ts";

// Actual compiled synthetic Renderer, no style/DOM overrides and no Native or historical credit.

const output = process.env.GE_MATRIX_OUTPUT;
assert.ok(
  output && path.isAbsolute(output),
  "Set absolute private output directory",
);
await mkdir(output, { recursive: true });
assert.equal(
  (await readdir(output)).length,
  0,
  "Output must be fresh, not an old matrix",
);
const scratch = await mkdtemp(
  path.join(
    process.env.GE_MATRIX_BROWSER_TMP ?? os.tmpdir(),
    "gd-integrated-theme-",
  ),
);
const savedDist = process.env.GE_MATRIX_DIST;
assert.ok(
  savedDist,
  "Reuse the shared renderer fixture build: set GE_VISUAL_FIXTURE_DIST",
);
const dist = path.resolve(savedDist);
let server;
let chrome;
let socket;
let writer;
let writerRead;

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
  ".png": "image/png",
  ".webp": "image/webp",
};
try {
  const sourceIdentity = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  const sourceTree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], {
    encoding: "utf8",
  }).trim();
  assert.match(sourceIdentity, /^[0-9a-f]{40}$/);
  assert.equal(
    process.env.GITHUB_SHA,
    sourceIdentity,
    "Shared build and PR checkout must be same GitHub source",
  );
  const fixtureHashes = {};
  for (const fixtureFile of [
    "test/desktop-layout-browser/fixture.html",
    "test/apple-repo-browser/fixture.html",
    "test/apple-review-browser/fixture.html",
  ]) {
    fixtureHashes[fixtureFile] = createHash("sha256")
      .update(await readFile(path.join(dist, fixtureFile)))
      .digest("hex");
  }
  await writeFile(
    path.join(output, "source.json"),
    JSON.stringify(
      {
        sourceIdentity,
        sourceTree,
        fixtureHashes,
        runId: process.env.GITHUB_RUN_ID,
        mode: process.env.GE_MATRIX_MODE,
      },
      null,
      2,
    ),
  );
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

  // One bounded writer process keeps only each PNG's bytes + one contact
  // sheet in memory and writes directly into final archives.
  writer = spawn(
    process.env.GE_MATRIX_PYTHON || "python3",
    [fileURLToPath(new URL("./archive-writer.py", import.meta.url)), output],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  writerRead = createInterface({ input: writer.stdout });
  const answers = writerRead[Symbol.asyncIterator]();
  let sequence = 0;
  async function archive(message) {
    const id = ++sequence;
    const input = JSON.stringify({ ...message, id }) + "\n";
    await new Promise((resolve, reject) =>
      writer.stdin.write(input, (error) => (error ? reject(error) : resolve())),
    );
    const result = await answers.next();
    assert.ok(!result.done, "Archive writer unexpectedly stopped");
    const answer = JSON.parse(result.value);
    assert.equal(answer.id, id);
    if (!answer.ok) throw new Error(answer.error);
    return answer.value;
  }
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  // The selected Commit starts at the shared History overview. Use actual
  // trusted pointer input (and the real buttons), never click()/DOM projection.
  async function clickCommitButton(label) {
    const point = await evaluate(
      `(()=>{const button=document.querySelector(".ge-mr-selected-commit button[aria-label="+JSON.stringify(${JSON.stringify(label)})+"]");if(!button||button.disabled)return null;const r=button.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);return r.width>0&&r.height>0&&hit&&button.contains(hit)?{x,y}:null})()`,
    );
    assert.ok(point, "Commit control visible and hit-testable: " + label);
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
  async function commitView() {
    return evaluate(
      `(()=>{const pane=document.querySelector(".ge-mr-selected-commit"),rail=document.querySelector(".ge-mr-commits-rail"),tree=pane?.querySelector('[role="tree"]'),rect=tree?.getBoundingClientRect();return {oid:pane?.dataset.mrCommitOid??null,overview:!!pane?.querySelector(".ge-history-overview"),detail:!!pane?.querySelector(".ge-commit-header"),rightTree:!!tree&&!!rect&&rect.width>0&&rect.height>0&&!rail?.contains(tree),railCount:rail?.querySelectorAll("[data-mr-commit-list] button[data-row]").length??0,selectedRailOid:rail?.querySelector("button[data-row][aria-current=true]")?.dataset.row??null,overviewFile:!!pane?.querySelector('.ge-history-overview button[title="src/navigation/first-commit.ts"]'),detailFile:!!tree?.querySelector('[data-path="src/navigation/first-commit.ts"]')}})()`,
    );
  }
  const scenes = [
    [
      "01-my-works",
      "desktop",
      "page=mywork&aggregate=1",
      "[data-my-work-url]",
      null,
      ".work-list",
    ],
    [
      "02-repositories",
      "desktop",
      "page=repositories&folder-grid=1",
      ".repositories-grid-card",
      null,
      ".repositories-card",
    ],
    [
      "03-repo-changes",
      "repo",
      "mode=changes",
      ".ge-repo-detail-pane",
      "changes",
      ".ge-repo-list-pane",
    ],
    [
      "04-repo-merge-requests",
      "repo",
      "mode=pulls",
      ".repo-pr-list",
      "pulls",
      ".ge-repo-list-pane",
    ],
    [
      "05-repo-worktrees",
      "repo",
      "mode=worktrees",
      ".ge-worktrees-table",
      "worktrees",
      ".ge-worktrees-table",
    ],
    [
      "06-repo-tags",
      "repo",
      "mode=tags",
      ".ge-repo-list-pane",
      "tags",
      ".ge-repo-list-pane",
    ],
    [
      "07-repo-history",
      "repo",
      "mode=history",
      ".ge-history-row",
      "history",
      ".ge-repo-list-pane",
    ],
    [
      "08-mr-conversation",
      "review",
      "mode=conversation",
      ".review-conversation-content",
      "conversation",
      ".review-conversation-panel",
    ],
    [
      "09-mr-commits",
      "review",
      "mode=commits",
      '.ge-mr-selected-commit .ge-history-overview button[title="src/navigation/first-commit.ts"]',
      "commits",
      ".ge-mr-commits-rail",
    ],
    [
      "09a-mr-commit-changes",
      "review",
      "mode=commits&matrix-detail=1",
      '.ge-mr-selected-commit .ge-history-overview button[title="src/navigation/first-commit.ts"]',
      "commits",
      ".ge-mr-commits-rail",
    ],
    [
      "10-mr-changes",
      "review",
      "mode=design-diff",
      ".diff-tailwindcss-wrapper",
      "files",
      ".gd-workspace-list-rail",
    ],
    [
      "11-mr-review",
      "review",
      "mode=review-center",
      ".review-center-card",
      "review",
      ".review-center-card",
    ],
    [
      "12-all-worktrees",
      "desktop",
      "page=all-worktrees",
      ".ge-worktrees-grid-all",
      null,
      ".ge-worktrees-table",
    ],
    [
      "13-settings",
      "desktop",
      "page=settings&panel=appearance&docs=settings",
      ".gd-section-rail",
      null,
      ".gd-section-rail",
    ],
  ];
  // These are actual documented Settings fixture routes; no synthetic page shell.
  const extraScenes = [
    [
      "14-help",
      "desktop",
      "page=help",
      ".gd-section-rail",
      null,
      ".gd-section-rail",
    ],
    ...[
      ["general", "General"],
      ["keyboard", "Keyboard"],
      ["about", "About"],
      ["ai", "AI"],
      ["mcp-servers", "MCP servers"],
      ["commands", "Slash commands"],
      ["automations", "Automations"],
      ["agent-integrations", "Agent integrations"],
    ].map(([panel, heading], i) => [
      `${15 + i}-settings-${panel}`,
      "desktop",
      `page=settings&panel=${panel}&docs=settings`,
      ".gd-section-rail",
      heading,
      ".gd-section-rail",
    ]),
  ];
  const state = (anchor) =>
    evaluate(`(()=>{const root=document.documentElement,s=getComputedStyle(root),toggle=document.querySelector('.work-layout-toggle'),strip=document.querySelector('.work-document-strip'),seat=strip?.querySelector(':scope > [data-glass-selection]'),ss=seat&&getComputedStyle(seat),rect=seat?.getBoundingClientRect(),rail=document.querySelector('.work-vertical-tabs'),panel=${JSON.stringify(anchor)}&&document.querySelector(${JSON.stringify(anchor)}),loading=document.querySelector('[data-review-loading-nav]');
    // Read-only diagnostic for opaque/alpha solid surfaces. Gradients and
    // mixed-opacity ancestors are flagged unresolved for visual inspection,
    // not asserted as WCAG passing; SVG and compact icon controls need manual
    // non-text contrast review separately.
    const ctx=document.createElement("canvas").getContext("2d",{willReadFrequently:true});
    const rgba=css=>{ctx.clearRect(0,0,1,1);ctx.fillStyle="rgba(0,0,0,0)";ctx.fillStyle=css;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data]};
    const composite=(a,b)=>{const f=a[3]/255;return [0,1,2].map(i=>a[i]*f+b[i]*(1-f)).concat(255)};
    const lum=v=>v.slice(0,3).map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((a,c,i)=>a+c*[.2126,.7152,.0722][i],0);
    const textContrast=e=>{if(!e.textContent.trim()||e.matches(":disabled,[aria-disabled=true]"))return null;
      const chain=[];for(let a=e;a;a=a.parentElement){const s=getComputedStyle(a);if(s.backgroundImage!=="none"||parseFloat(s.opacity)<1||s.backdropFilter!=="none")return {unresolved:true};chain.push(rgba(s.backgroundColor));if(chain.at(-1)[3]===255)break;}
      if(chain.at(-1)?.[3]!==255)return {unresolved:true};
      let bg=chain.pop();while(chain.length)bg=composite(chain.pop(),bg);
      const style=getComputedStyle(e),fg=composite(rgba(style.color),bg),l1=lum(fg),l2=lum(bg);
      const rawRatio=(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);
      return {ratio:Math.round(rawRatio*100)/100,rawRatio,threshold:parseFloat(style.fontSize)>=24||parseFloat(style.fontSize)>=18.66&&parseFloat(style.fontWeight)>=700?3:4.5};
    };
    const resolveListSurface=list=>{const probe=document.createElement("span");probe.style.cssText="position:absolute;visibility:hidden;pointer-events:none;background:var(--ge-surface,var(--card))";list.appendChild(probe);try{return getComputedStyle(probe).backgroundColor;}finally{probe.remove();}};
    return {
    theme:root.dataset.theme,slate:root.classList.contains("slate"),darkAccent:root.hasAttribute("data-dark-accent-workspace"),white:root.hasAttribute("data-white-workspace"),accent:s.getPropertyValue("--accent").trim().toLowerCase(),ring:s.getPropertyValue("--ring").trim().toLowerCase(),sidebar:root.style.getPropertyValue("--sidebar").trim().toLowerCase(),bundled:root.hasAttribute('data-ge-bundled-glass'),dark:root.classList.contains('dark'),primary:s.getPropertyValue('--primary').trim().toLowerCase(),shell:s.getPropertyValue('--ge-shell').trim().toLowerCase(),gapToken:s.getPropertyValue('--ge-workspace-adjacent-gap').trim(),
    layout:toggle?.dataset.layout,railVertical:strip?.hasAttribute('data-vertical'),gap:rail&&panel?panel.getBoundingClientRect().left-rail.getBoundingClientRect().right:null,railWidth:rail?.getBoundingClientRect().width??null,contentPadding:parseFloat(getComputedStyle(document.querySelector('.gd-desktop-content')).paddingInlineStart)||0,
    railPaint:rail&&{bg:getComputedStyle(rail).backgroundColor,image:getComputedStyle(rail).backgroundImage,shadow:getComputedStyle(rail).boxShadow,blur:getComputedStyle(rail).backdropFilter,radius:getComputedStyle(rail).borderRadius},
    bodyRect:panel&&[panel.getBoundingClientRect().left,panel.getBoundingClientRect().top,panel.getBoundingClientRect().right,panel.getBoundingClientRect().bottom],
    topControls:[...document.querySelectorAll('.work-layout-controls button')].filter(e=>e.getClientRects().length).map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]}),
    diagnostics:[...document.querySelectorAll('.gd-desktop-content button,.work-titlebar-tabs button,.work-document-strip button,.gd-desktop-content [role=tab],.gd-desktop-content h1,.gd-desktop-content h2,.gd-desktop-content h3,.gd-desktop-content a[href],.gd-desktop-content label')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.top>=0&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight}).slice(0,120).map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {label:e.getAttribute("aria-label")||e.textContent.trim().slice(0,80),rect:[r.x,r.y,r.width,r.height],covered:!!hit&&!e.contains(hit),color:s.color,background:s.backgroundColor,outline:s.outline,disabled:e.matches(":disabled,[aria-disabled=true]"),contrast:textContrast(e)}}).filter(e=>e.covered||!e.disabled),
    scrollOwners:[...document.querySelectorAll('.gd-desktop-content *')].filter(e=>{const s=getComputedStyle(e);return e.clientHeight>0&&e.scrollHeight>e.clientHeight+1&&/auto|scroll/.test(s.overflowY)}).slice(0,25).map(e=>({tag:e.tagName,className:String(e.className).slice(0,200),height:e.clientHeight,range:e.scrollHeight-e.clientHeight})),
    viewportOverflow:document.documentElement.scrollWidth>innerWidth+1,
    repoMrList:(()=>{const list=document.querySelector(".repo-pr-list.work-list"),header=list?.querySelector(".repo-pr-heading"),row=list?.querySelector('button[data-row^="remote:"]'),cells=row?.querySelector(".repo-pr-columns"),labels=cells?.querySelector("[data-work-label-overflow]");return header&&row&&cells?{background:getComputedStyle(list).backgroundColor,expectedBackground:resolveListSurface(list),headerTracks:getComputedStyle(header).gridTemplateColumns,rowTracks:getComputedStyle(cells).gridTemplateColumns,headerX:header.getBoundingClientRect().x,rowX:cells.getBoundingClientRect().x,rowHeight:cells.getBoundingClientRect().height,selectedFill:row.classList.contains("bg-accent")||row.classList.contains("work-row-current"),labelBar:labels&&getComputedStyle(labels).scrollbarWidth,labelRange:labels?labels.scrollWidth-labels.clientWidth:null,discussion:!!cells.querySelector("[data-discussion-count]"),updated:!!cells.querySelector('[data-slot="work-updated"]')}:null})(),

    seat:ss&&{image:ss.backgroundImage,shadow:ss.boxShadow,border:ss.borderTopWidth,rect:rect&&[rect.x,rect.y,rect.width,rect.height]},
    repo:document.querySelector('[data-repo-tab]')?.dataset.repoTab,fixtureRepo:!!document.querySelector('[data-fixture-visual-matrix="repo"]'),mr:document.querySelector('.review-workbench-tab[aria-pressed="true"]')?.dataset.reviewSection,loading:!!loading,
    heading:document.querySelector('.gd-desktop-content h1')?.textContent.trim(),settingsOuterHeading:!!document.querySelector('.gd-desktop-content .ge-page-heading'),
    chats:[...document.querySelectorAll('.ge-workspace-chat-toggle')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().width>0).map(e=>{const r=e.getBoundingClientRect();return {label:e.getAttribute('aria-label'),text:e.textContent.trim(),svg:!!e.querySelector('svg'),height:r.height,width:r.width,top:r.top,titlebar:!!e.closest('.work-titlebar-tabs,.gd-workspace-toolbar,.ge-repo-toolbar,.review-workbench-nav')};}),
    oldMyWorkRow:!!document.querySelector('.my-work-design .ge-work-overview-scopes'),
    worktreeActiveAgentContrast:[...document.querySelectorAll(".ge-worktrees-table button[data-worktree-agent-active]")].filter(e=>e.getClientRects().length&&!e.matches(":disabled,[aria-disabled=true]")).map(e=>({label:e.textContent.trim(),contrast:textContrast(e)})),
    rowActions:document.querySelectorAll('.ge-worktrees-page button[aria-label^="Actions for "]').length,
    oldManage:!![...document.querySelectorAll('.ge-worktrees-page button')].find(e=>e.textContent.trim()==='Manage'),
    topHost:!!document.querySelector('.work-titlebar-workspace-host'),
    bodyText:document.querySelector('.gd-desktop-content')?.innerText.slice(0,180)
  };})()`);
  const mode = process.env.GE_MATRIX_MODE;
  assert.ok(
    mode === "light" || mode === "dark",
    "Use one exact light/dark shard",
  );
  assert.equal(LIGHT_THEMES.length, 11);
  assert.equal(DARK_THEMES.length, 11);
  const themes = [...(mode === "light" ? LIGHT_THEMES : DARK_THEMES), "system"];
  const layouts = ["horizontal", "vertical", "compact"];
  const baseTokens = {
    light: {
      "--primary": "#b2243a",
      "--accent": "#fbe4e8",
      "--ring": "#bd3047",
    },
    dark: {
      "--primary": "#ff7b8a",
      "--accent": "#492830",
      "--ring": "#fa8491",
    },
    slate: {
      "--primary": "#ee818e",
      "--accent": "#4c303a",
      "--ring": "#ee8e99",
    },
  };
  await send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: mode }],
  });
  const results = [];
  for (const palette of themes) {
    const id = palette === "system" ? "system-" + mode : palette;
    const expected = hostThemeResources.resolve(
      { ...DEFAULT_THEME_PREFERENCES, theme: palette },
      mode === "dark",
    );
    const tokens = baseTokens[expected.resolved] ?? expected.accentTokens;
    for (const layout of layouts) {
      const pageRoster =
        palette === "apple-neutral-" + mode
          ? [...scenes, ...extraScenes]
          : scenes;
      for (const [name, kind, q, selector, selected, anchor] of pageRoster) {
        let actual = null,
          screenshot = false,
          error = null;
        try {
          const fixtureDir =
            kind === "desktop"
              ? "desktop-layout-browser"
              : "apple-" + kind + "-browser";
          const uri =
            fixture.replace("desktop-layout-browser", fixtureDir) +
            `?layout=${layout}&palette=${palette}&theme=${mode}&${kind === "desktop" ? "" : "docs=1&"}${kind === "repo" ? "visual-matrix=1&" : ""}${q}`;
          await send("Page.navigate", { url: uri });
          await until(
            () =>
              evaluate(
                `location.href===${JSON.stringify(uri)}&&!!document.querySelector(${JSON.stringify(selector)})&&!!document.querySelector('.work-layout-toggle')`,
              ),
            name + " loaded",
            20000,
          );
          await until(
            () =>
              evaluate(
                `(()=>{const seat=document.querySelector(".work-document-strip > [data-glass-selection]");return location.href===${JSON.stringify(uri)}&&document.documentElement?.dataset.theme===${JSON.stringify(expected.resolved)}&&document.querySelector(".work-layout-toggle")?.dataset.layout===${JSON.stringify(layout)}&&seat?.getBoundingClientRect().width>1&&(${JSON.stringify(kind)}==="repo"?document.querySelector("[data-repo-tab]")?.dataset.repoTab===${JSON.stringify(selected)}&&!!document.querySelector('[data-fixture-visual-matrix="repo"]'):${JSON.stringify(kind)}==="review"?document.querySelector('.review-workbench-tab[aria-pressed="true"]')?.dataset.reviewSection===${JSON.stringify(selected)}&&!document.querySelector("[data-review-loading-nav]"):true)})()`,
              ),
            name + " exact theme/layout/section",
            20000,
          );
          let commitRoundTrip;
          if (name === "09-mr-commits" || name === "09a-mr-commit-changes") {
            const overview = await commitView();
            assert.ok(
              overview.oid &&
                overview.overview &&
                overview.overviewFile &&
                !overview.detail &&
                overview.selectedRailOid === overview.oid &&
                overview.railCount > 0,
              JSON.stringify(overview),
            );
            if (name === "09a-mr-commit-changes") {
              const held = await send("Runtime.evaluate", {
                expression: 'document.querySelector(".ge-mr-commits-rail")',
                returnByValue: false,
              });
              assert.ok(held.result.objectId, "Live commit rail object");
              commitRoundTrip = { overview, railObject: held.result.objectId };
              await clickCommitButton("Open commit changes");
              await until(async () => {
                const view = await commitView();
                return (
                  view.oid === overview.oid &&
                  view.detail &&
                  view.rightTree &&
                  view.detailFile &&
                  view.selectedRailOid === overview.oid &&
                  !view.overview
                );
              }, name + " actual right commit file tree");
              commitRoundTrip.detail = await commitView();
            }
          }
          await send("Input.dispatchMouseEvent", {
            type: "mouseMoved",
            x: 4,
            y: 4,
          });
          await delay(400);
          await evaluate(
            "document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))",
          );
          actual = await state(anchor);
          const r = await send("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: false,
          });
          await archive({
            op: "capture",
            theme: id,
            mode,
            layout,
            name,
            png: r.data,
          });
          screenshot = true;
          if (commitRoundTrip) {
            const held = commitRoundTrip.railObject;
            try {
              const equal = async () => {
                const result = await send("Runtime.callFunctionOn", {
                  objectId: held,
                  functionDeclaration:
                    'function(){return this===document.querySelector(".ge-mr-commits-rail")}',
                  returnByValue: true,
                });
                return result.result.value === true;
              };
              assert.equal(
                await equal(),
                true,
                "MR commit rail retained while opening selected changes",
              );
              await clickCommitButton("Back to commit details");
              await until(async () => {
                const view = await commitView();
                return (
                  view.oid === commitRoundTrip.overview.oid &&
                  view.overview &&
                  view.overviewFile &&
                  view.selectedRailOid === commitRoundTrip.overview.oid &&
                  !view.detail
                );
              }, name + " back to same commit overview");
              const back = await commitView();
              assert.equal(
                await equal(),
                true,
                "MR commit rail retained on Back",
              );
              assert.equal(back.railCount, commitRoundTrip.overview.railCount);
              actual.commitRoundTrip = {
                overview: commitRoundTrip.overview,
                detail: commitRoundTrip.detail,
                back,
                sameRail: true,
              };
            } finally {
              await send("Runtime.releaseObject", { objectId: held }).catch(
                () => undefined,
              );
            }
          }
          assert.equal(actual.theme, expected.resolved);
          assert.equal(actual.dark, expected.dark);
          assert.equal(actual.slate, expected.slate);
          assert.equal(actual.darkAccent, expected.darkAccent);
          assert.equal(actual.white, false);
          assert.equal(actual.bundled, true);
          assert.equal(actual.primary, tokens["--primary"].toLowerCase());
          assert.equal(actual.accent, tokens["--accent"].toLowerCase());
          assert.equal(actual.ring, tokens["--ring"].toLowerCase());
          assert.equal(actual.sidebar, expected.railTint?.toLowerCase() ?? "");
          assert.equal(actual.gapToken, "8px");
          assert.equal(actual.layout, layout);
          assert.equal(actual.railVertical, layout !== "horizontal");
          assert.equal(actual.seat.image, "none");
          assert.equal(actual.seat.shadow, "none");
          assert.equal(actual.seat.border, "0px");
          assert.equal(actual.viewportOverflow, false);
          if (layout === "horizontal") {
            assert.equal(actual.topHost, false);
            assert.ok(
              actual.seat.rect[1] < 60 && actual.seat.rect[2] > 30,
              JSON.stringify(actual.seat),
            );
          } else {
            assert.ok(
              actual.bodyRect && Math.abs(actual.gap - 8) <= 1,
              JSON.stringify({ name, gap: actual.gap }),
            );
            assert.deepEqual(actual.railPaint, {
              bg: "rgba(0, 0, 0, 0)",
              image: "none",
              shadow: "none",
              blur: "none",
              radius: "0px",
            });
            assert.equal(actual.contentPadding, 0);
          }
          if (layout === "compact")
            assert.ok(
              Math.abs(actual.railWidth - 46) <= 0.5,
              JSON.stringify({ name, railWidth: actual.railWidth }),
            );
          assert.equal(
            actual.topControls.length,
            3,
            "Layout/back/forward controls all present",
          );
          if (actual.topControls.length > 1) {
            const centers = actual.topControls.map((r) => r[1] + r[3] / 2);
            assert.ok(
              Math.max(...centers) - Math.min(...centers) <= 1,
              "Titlebar layout controls share centerline",
            );
            assert.ok(
              actual.topControls.every((r) => Math.abs(r[3] - 32) <= 1),
              "Layout control heights must match",
            );
            const ordered = [...actual.topControls].sort((a, b) => a[0] - b[0]);
            for (let i = 1; i < ordered.length; i++)
              assert.ok(
                ordered[i][0] >= ordered[i - 1][0] + ordered[i - 1][2] - 1,
                "Layout controls overlap",
              );
            assert.ok(
              ordered.every(
                (r) =>
                  r[0] >= -1 &&
                  r[1] >= -1 &&
                  r[0] + r[2] <= 1441 &&
                  r[1] + r[3] <= 901,
              ),
              "Layout control clipped by viewport",
            );
          }
          if (name === "01-my-works") assert.equal(actual.oldMyWorkRow, false);
          if (name === "04-repo-merge-requests") {
            const list = actual.repoMrList;
            assert.ok(list, "shared actual Repo MR WorkList");
            assert.equal(
              list.background,
              list.expectedBackground,
              "Repo MR surface must use the active theme surface",
            );
            assert.equal(list.headerTracks, list.rowTracks);
            assert.ok(
              Math.abs(list.headerX - list.rowX) <= 1 && list.rowHeight >= 51,
              JSON.stringify(list),
            );
            assert.equal(list.selectedFill, false);
            assert.equal(list.labelBar, "none");
            assert.ok(
              list.labelRange > 0 && list.discussion && list.updated,
              JSON.stringify(list),
            );
          }
          if (name === "05-repo-worktrees") {
            assert.equal(actual.oldManage, false);
            assert.ok(actual.rowActions > 0, "Missing inline row actions");
            assert.equal(actual.worktreeActiveAgentContrast.length, 2);
            for (const action of actual.worktreeActiveAgentContrast) {
              assert.ok(
                action.contrast?.rawRatio >= 4.5,
                `Active worktree action contrast: ${JSON.stringify(action)}`,
              );
            }
          }
          if (name === "13-settings" || name.includes("-settings-")) {
            assert.equal(actual.heading, selected ?? "Appearance");
            assert.equal(actual.settingsOuterHeading, false);
          }
          if (
            kind === "repo" ||
            kind === "review" ||
            name === "13-settings" ||
            name.includes("-settings-")
          ) {
            assert.equal(
              actual.chats.length,
              1,
              JSON.stringify({ name, chats: actual.chats }),
            );
            const chat = actual.chats[0];
            assert.ok(
              chat.svg &&
                chat.text === "" &&
                Math.abs(chat.height - 32) <= 1 &&
                Math.abs(chat.width - 28) <= 1 &&
                chat.titlebar,
              JSON.stringify({ name, chat }),
            );
            if (
              (name === "13-settings" || name.includes("-settings-")) &&
              layout === "horizontal"
            )
              assert.ok(
                chat.top < 80,
                "Settings Chat must be in the top toolbar, not halfway down body",
              );
          }
          // One keyboard traversal on each theme/layout (My Works). Existing
          // shared semantic checks exercise actual targeted controls/menus.
          if (name === "01-my-works") {
            await send("Input.dispatchKeyEvent", {
              type: "keyDown",
              key: "Tab",
              code: "Tab",
              windowsVirtualKeyCode: 9,
            });
            await send("Input.dispatchKeyEvent", {
              type: "keyUp",
              key: "Tab",
              code: "Tab",
              windowsVirtualKeyCode: 9,
            });
            actual.keyboardFocus = await evaluate(
              `(()=>{const e=document.activeElement,s=getComputedStyle(e),r=e.getBoundingClientRect();return {tag:e.tagName,label:e.getAttribute("aria-label")||e.textContent.trim().slice(0,80),focusVisible:e.matches(":focus-visible"),outline:s.outline,shadow:s.boxShadow,rect:[r.x,r.y,r.width,r.height]}})()`,
            );
          }
        } catch (e) {
          error = String(e);
          if (String(e).includes("STOP:")) throw e;
        }
        const result = {
          mode,
          palette: id,
          layout,
          name,
          actual,
          error,
          screenshot,
          ok: !error && screenshot,
          manualFlags: actual
            ? {
                coveredControls: actual.diagnostics
                  .filter((x) => x.covered)
                  .map((x) => x.label),
                solidContrastBelowThreshold: actual.diagnostics
                  .filter((x) => x.contrast?.ratio < x.contrast?.threshold)
                  .map((x) => ({ label: x.label, ...x.contrast })),
                contrastUnresolved: actual.diagnostics.filter(
                  (x) => x.contrast?.unresolved,
                ).length,
                noVisibleKeyboardFocus: actual.keyboardFocus
                  ? !actual.keyboardFocus.focusVisible
                  : null,
              }
            : null,
        };
        results.push(result);
        console.log(
          JSON.stringify({
            mode,
            palette: id,
            layout,
            name,
            ok: result.ok,
            error,
            screenshot,
          }),
        );
        await appendFile(
          path.join(output, "results.jsonl"),
          JSON.stringify(result) + "\n",
        );
      }
      await writeFile(
        path.join(output, "results.json"),
        JSON.stringify(results),
      );
      await archive({ op: "sheet", theme: id, mode, layout });
      if (palette === "apple-neutral-" + mode)
        await archive({ op: "sheet", theme: id, mode, layout, extra: true });
    }
    await archive({
      op: "finish",
      theme: id,
      mode,
      identity: sourceIdentity,
      caption:
        "Actual shared compiled Web Renderer; missing/failed states remain explicit in results.json.",
    });
  }
  const unique = new Set(
    results.map((x) => [x.palette, x.layout, x.name].join("/")),
  );
  assert.equal(results.length, 531);
  assert.equal(unique.size, 531);
  const failures = results.filter((x) => !x.ok).length;
  await writeFile(
    path.join(output, "summary.json"),
    JSON.stringify(
      {
        mode,
        expected: 531,
        coreExpected: 468,
        selectedCommitDetailExpected: 36,
        extraExpected: 27,
        visited: results.length,
        passed: results.length - failures,
        failures,
        sourceIdentity,
        sourceTree,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({ mode, expected: 531, failures, sourceIdentity }),
  );
  if (failures) process.exitCode = 1;
} finally {
  if (writer) {
    writer.stdin.end();
    await Promise.race([
      new Promise((resolve) => writer.once("exit", resolve)),
      delay(1500),
    ]);
    if (writer.exitCode === null) writer.kill();
  }
  writerRead?.close();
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
