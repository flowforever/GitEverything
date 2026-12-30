// Real native Linux WebKit + X11 keyboard journey. Entry is the existing native
// runner immediately after Unstage, before Commit/Stash mutate the fixture.
// No DOM event injection, mock IPC, synthetic keyboard JS, profile writes, or
// installed package / physical screen reader claim.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createNativeClick } from "./e2e-native-click.mjs";

export function assertFixtureProfile(root, profile) {
  const resolved = realpathSync(profile);
  const relative = path.relative(realpathSync(root), resolved);
  assert.ok(
    relative &&
      !path.isAbsolute(relative) &&
      relative !== ".." &&
      !relative.startsWith(".." + path.sep),
    "AppData must resolve inside disposable fixture",
  );
  return resolved;
}
export function layoutMatches(s, mode) {
  return (
    s?.visibleToggles === 1 &&
    s.mode === mode &&
    s.layout?.vertical === (mode !== "horizontal") &&
    s.layout?.railCollapsed === (mode === "compact")
  );
}
export function paletteMatches(s, value) {
  return (
    s?.focused === true &&
    s.documentFocused === true &&
    s.visibleInputs === 1 &&
    s.value === value
  );
}
export function decodeNativeScreenshot(shot) {
  assert.equal(typeof shot, "string");
  const png = Buffer.from(shot, "base64");
  assert.ok(png.length > 100);
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.toString("ascii", 12, 16), "IHDR");
  assert.ok(png.readUInt32BE(16) >= 320 && png.readUInt32BE(20) >= 240);
  return png;
}

export async function testNativeAppPreferences({
  api,
  dom,
  until,
  git,
  repo,
  out,
  record,
}) {
  assert.equal(process.platform, "linux", "X11 native keyboard (Linux only)");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.RUNNER_OS, "Linux");
  assert.ok(process.env.DISPLAY);
  const root = realpathSync(process.env.GE_NATIVE_DIR);
  const checkout = realpathSync(repo);
  assert.equal(
    checkout,
    realpathSync(path.join(root, "home", "FixtureCheckout")),
  );
  const beforeGit = [
    git("rev-parse", "HEAD"),
    git("write-tree"),
    git("status", "--porcelain"),
  ];
  const guard = () => {
    assert.equal(realpathSync(repo), checkout);
    assert.deepEqual(
      [
        git("rev-parse", "HEAD"),
        git("write-tree"),
        git("status", "--porcelain"),
      ],
      beforeGit,
    );
  };
  const profile = assertFixtureProfile(
    root,
    await api("POST", "/execute/async", {
      script:
        "const done=arguments[arguments.length-1]; window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",
      args: [],
    }),
  );
  const diskZoom = () =>
    JSON.parse(readFileSync(path.join(profile, "settings.json"), "utf8"))
      .settings.zoom;
  const css = createNativeClick({
    api,
    dom,
    until,
    guard,
    label: "app preferences",
  });
  const click = (selector) => css("css selector", selector);
  const key = async (chord) => {
    guard();
    assert.equal(
      await dom("return document.hasFocus()"),
      true,
      "Native WebView must own keyboard focus",
    );
    const r = spawnSync("xdotool", ["key", "--clearmodifiers", chord], {
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(r.status, 0, r.stderr);
  };
  const capture = async (name) =>
    writeFileSync(
      path.join(out, name + ".png"),
      decodeNativeScreenshot(await api("GET", "/screenshot")),
    );
  const tabId = JSON.stringify(["repository", checkout]);
  const active = () =>
    dom(
      `return [...document.querySelectorAll('[data-work-tab][aria-selected="true"]')].filter(n=>n.getClientRects().length>0).map(n=>n.getAttribute("data-work-tab"))`,
    );
  const exactActive = async (id) =>
    JSON.stringify(await active()) === JSON.stringify([id]);
  await until(() => exactActive(tabId), "exact fixture repo active");
  await click('[data-row="unstaged:e2e-file.txt"]');

  const palette = () =>
    dom(`const visible=n=>n.getClientRects().length>0&&getComputedStyle(n).visibility==="visible"&&!n.closest("[hidden]");
    const inputs=[...document.querySelectorAll('[role="dialog"] input[aria-label="Search commands"]')].filter(visible);
    const n=inputs[0]; return {visibleInputs:inputs.length,documentFocused:document.hasFocus(),focused:n===document.activeElement,value:n?.value,
      highlighted:[...document.querySelectorAll('[role="dialog"] [data-highlighted="true"]')].filter(visible).map(b=>b.querySelector('span')?.textContent.trim())};`);
  await key("ctrl+k");
  await until(
    async () => paletteMatches(await palette(), ""),
    "native Ctrl+K opens and focuses command palette",
  );
  // Literal key input must be delivered to focused search, not a workspace shortcut.
  await key("z");
  await until(
    async () =>
      paletteMatches(await palette(), "z") && (await exactActive(tabId)),
    "literal key remains in palette",
  );
  await capture("native-app-palette-focused");
  await key("Escape");
  await until(
    async () =>
      (await palette()).visibleInputs === 0 && (await exactActive(tabId)),
    "Escape dismisses palette without switching repo",
  );
  // Reopen, type actual keyboard sequence, and execute exact highlighted command.
  await key("ctrl+k");
  await until(
    async () => paletteMatches(await palette(), ""),
    "palette resets search and refocuses",
  );
  for (const letter of [
    "o",
    "p",
    "e",
    "n",
    "space",
    "s",
    "e",
    "t",
    "t",
    "i",
    "n",
    "g",
    "s",
  ])
    await key(letter);
  await until(async () => {
    const p = await palette();
    return (
      paletteMatches(p, "open settings") &&
      JSON.stringify(p.highlighted) === JSON.stringify(["Open settings"])
    );
  }, "native key input matches exact Open settings command");
  await key("Return");
  await until(
    async () =>
      (await palette()).visibleInputs === 0 && (await exactActive("settings")),
    "native Enter opens Settings",
  );
  await capture("native-app-palette-settings");
  record(
    "GE-APP-008",
    "real native keyboard command palette focus, literal input, Escape and Enter",
    {
      realX11Keyboard: true,
      exactCommand: "Open settings",
      priorCheckout: checkout,
      screenshots: [
        "native-app-palette-focused.png",
        "native-app-palette-settings.png",
      ],
    },
  );

  // Titlebar layout toggle is always on-screen; the actual layout mirror is
  // read only. Each mode must be selected, persisted and leave Settings active.
  const layout = () =>
    dom(`const visible=n=>n.getClientRects().length>0&&getComputedStyle(n).visibility==="visible"&&!n.closest("[hidden]");
    const items=[...document.querySelectorAll('button.work-layout-toggle')].filter(visible);
    return {visibleToggles:items.length,mode:items[0]?.dataset.layout,layout:JSON.parse(localStorage.getItem("giteverything.work-tab-layout")??"null")};`);
  const initialMode = (await layout()).mode;
  assert.ok(["horizontal", "vertical", "compact"].includes(initialMode));
  const modes = ["horizontal", "vertical", "compact"];
  let mode = initialMode;
  for (let i = 0; i < modes.length; i++) {
    await click(`button.work-layout-toggle[data-layout="${mode}"]`);
    mode = modes[(modes.indexOf(mode) + 1) % modes.length];
    await until(
      async () =>
        layoutMatches(await layout(), mode) && (await exactActive("settings")),
      "actual layout and stored mirror: " + mode,
    );
    await capture("native-app-layout-" + mode);
  }
  assert.equal(mode, initialMode);
  record(
    "GE-APP-003",
    "native titlebar cycles all three workspace layouts and persists exact mirror",
    {
      restored: mode,
      checkedModes: modes,
      storage: "real WebView localStorage (not app restart)",
    },
  );

  await click(
    'nav[aria-label="Settings sections"] button[data-rail-item="appearance"]',
  );
  await until(
    () =>
      dom(
        `return document.querySelector('nav[aria-label="Settings sections"] button[data-rail-item="appearance"]')?.getAttribute("aria-current")==="page"`,
      ),
    "Appearance section selected",
  );
  const zoom = () =>
    dom(`const groups=[...document.querySelectorAll('[role="group"][aria-labelledby]')].filter(n=>{
    const names=(n.getAttribute('aria-labelledby')||"").split(/\\s+/).map(id=>document.getElementById(id)?.textContent.trim());
    return names.includes("Interface zoom")&&n.getClientRects().length>0;
    }); const g=groups[0], s=g?.querySelector('[role="status"]');
    return {groups:groups.length,status:s?.textContent.trim().replace(/\\s+/g," "),outLabel:g?.querySelector('button[aria-label="Zoom out"]')?.getAttribute("aria-label"),
      inLabel:g?.querySelector('button[aria-label="Zoom in"]')?.getAttribute("aria-label"),width:innerWidth,height:innerHeight};`);
  await until(
    async () => (await zoom()).status === "Zoom 100%",
    "fresh native zoom status",
  );
  const initialZoom = await zoom();
  assert.equal(initialZoom.groups, 1);
  assert.equal(initialZoom.outLabel, "Zoom out");
  assert.equal(initialZoom.inLabel, "Zoom in");
  await key("ctrl+minus");
  await until(async () => {
    const z = await zoom();
    return (
      z.status === "Zoom 90%" &&
      z.width > initialZoom.width &&
      diskZoom() === 0.9
    );
  }, "actual native WebView zoom out changes viewport and saved disk settings");
  // Scroll only to frame the screenshot; all preference changes above and
  // below are still real X11 keys (no DOM click or dispatched synthetic events).
  await dom(
    `document.querySelector('button[aria-label="Zoom out"]')?.scrollIntoView({block:"center"});return true`,
  );
  await until(
    () =>
      dom(`const n=document.querySelector('button[aria-label="Zoom out"]'); if(!n)return false;
    const r=n.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    return !!hit&&(hit===n||n.contains(hit));`),
    "actual zoom controls visible for evidence",
  );
  await capture("native-app-zoom90");
  await key("ctrl+0");
  await until(
    async () => (await zoom()).status === "Zoom 100%" && diskZoom() === 1,
    "native zoom reset persisted",
  );
  await capture("native-app-zoom100");
  guard();
  record(
    "GE-NAT-008",
    "real native keyboard zoom, named stepper and live status with saved disk value",
    {
      realX11Keyboard: true,
      verifiedViewportGrowth: true,
      persistedLevels: [0.9, 1],
      namedControls: true,
      physicalReader: false,
      screenshots: ["native-app-zoom90.png", "native-app-zoom100.png"],
    },
  );
  // Return to exact initial checkout for the shared runner. No app config
  // cleanup by writes; the hosted profile is disposable.
  await css("xpath", `//*[@data-work-tab='${tabId}']`);
  await until(() => exactActive(tabId), "return to exact fixture checkout");
  guard();
}
