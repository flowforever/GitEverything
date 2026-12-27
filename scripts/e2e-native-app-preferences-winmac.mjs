import {verifyDesktopInstrumentation} from "./e2e-native-desktop-frozen-proof.mjs";
// Actual instrumented Windows WebView2 / macOS WKWebView, via existing
// embedded WebDriver. Invoke after Unstage, before other fixture mutations.
// No OS-global keyboard, JS event injection, browser substitution or real account.
import assert from "node:assert/strict";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createNativeClick } from "./e2e-native-click.mjs";

export function normalizeFixturePath(p, platform = process.platform) {
  assert.equal(typeof p, "string");
  return platform === "win32"
    ? p.replaceAll("\\", "/").toLowerCase().replace(/\/+$/, "")
    : p.replace(/\/+$/, "");
}
export function assertExactIsolatedProfile(
  root,
  expected,
  resolved,
  platform = process.platform,
) {
  assert.equal(typeof resolved, "string");
  const norm = (p) => normalizeFixturePath(realpathSync(p), platform);
  assert.equal(
    norm(expected),
    norm(path.join(root, "profile")),
    "expected profile is fixture-only",
  );
  assert.equal(
    norm(resolved),
    norm(expected),
    "actual native AppData must match fixture profile",
  );
  const r = norm(root),
    p = norm(resolved);
  assert.ok(
    p.startsWith(r + "/") && p !== r,
    "AppData cannot escape fixture root",
  );
  return realpathSync(resolved);
}
export function paletteReady(s, value, requireSelection = false) {
  return (
    s?.visibleInputs === 1 &&
    s.focused === true &&
    s.documentFocused === true &&
    s.value === value &&
    (!requireSelection || (s.start === 0 && s.end === value.length))
  );
}
export function layoutReady(s, mode) {
  return (
    s?.count === 1 &&
    s.mode === mode &&
    s.stored?.vertical === (mode !== "horizontal") &&
    s.stored?.railCollapsed === (mode === "compact")
  );
}
export function zoomReady(s, level, diskLevel, beforeWidth) {
  return (
    s?.groups === 1 &&
    s.status === "Zoom " + Math.round(level * 100) + "%" &&
    s.outLabel === "Zoom out" &&
    s.inLabel === "Zoom in" &&
    s.resetLabel === "Reset zoom" &&
    diskLevel === level &&
    (beforeWidth === undefined || s.width > beforeWidth)
  );
}
export function decodeScreenshot(value) {
  assert.equal(typeof value, "string");
  const png = Buffer.from(value, "base64");
  assert.ok(png.length > 1000);
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.toString("ascii", 12, 16), "IHDR");
  assert.ok(png.readUInt32BE(16) >= 320 && png.readUInt32BE(20) >= 240);
  return png;
}

export async function testNativeAppPreferencesWinMac({
  api,
  dom,
  until,
  git,
  repo,
  out,
  record,
}) {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.ok(
    ["win32", "darwin"].includes(process.platform),
    "embedded native WebDriver only",
  );
  const platform = process.platform === "win32" ? "Windows" : "macOS";
  assert.equal(process.env.RUNNER_OS, platform);
  const instrumentation = JSON.parse(
    readFileSync(path.join(out, "test-instrumentation.json"), "utf8"),
  );
  verifyDesktopInstrumentation(out,instrumentation);
  assert.equal(instrumentation.instrumented, true);
  assert.equal(instrumentation.existingPackageIdentitiesUnchanged, true);
  if (platform === "macOS") {
    assert.equal(instrumentation.runtimeMacDataStoreIdentity, true);
    const identity = readFileSync(
      path.join(out, "test-webview-id.txt"),
      "utf8",
    ).trim();
    assert.match(identity, /^[0-9a-f]{32}$/);
    assert.equal(identity, process.env.GE_NATIVE_WEBVIEW_ID);
    assert.ok(
      readFileSync(path.join(out, "app-seeded.log"), "utf8")
        .split(/\r?\n/)
        .includes("GE_NATIVE_WEBVIEW_ID_APPLIED=" + identity),
    );
  }
  const root = process.env.GE_NATIVE_DIR;
  const profile = assertExactIsolatedProfile(
    root,
    process.env.GE_NATIVE_PROFILE,
    await api("POST", "/execute/async", {
      script:
        "const done=arguments[arguments.length-1]; window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",
      args: [],
    }),
  );
  assert.equal(await dom("return Boolean(window.__TAURI_INTERNALS__)"), true);
  const norm = (p) => normalizeFixturePath(realpathSync(p));
  assert.equal(norm(repo), norm(path.join(root, "home", "FixtureCheckout")));
  const originalGit = [
    git("rev-parse", "HEAD"),
    git("write-tree"),
    git("status", "--porcelain"),
    git("stash", "list"),
  ];
  const file = path.join(repo, "e2e-file.txt"),
    originalFile = readFileSync(file);
  const guard = () => {
    assert.equal(norm(repo), norm(path.join(root, "home", "FixtureCheckout")));
    assert.deepEqual(
      [
        git("rev-parse", "HEAD"),
        git("write-tree"),
        git("status", "--porcelain"),
        git("stash", "list"),
      ],
      originalGit,
    );
    assert.deepEqual(readFileSync(file), originalFile);
  };
  const press = createNativeClick({
    api,
    dom,
    until,
    guard,
    label: "embedded app preferences " + platform,
  });
  const click = (selector) => press("css selector", selector);
  const screenshot = async (name) =>
    writeFileSync(
      path.join(out, name + ".png"),
      decodeScreenshot(await api("GET", "/screenshot")),
    );
  const tabId = JSON.stringify(["repository", normalizeFixturePath(repo)]);
  const active = async (id) =>
    JSON.stringify(
      await dom(
        `return [...document.querySelectorAll('[data-work-tab][aria-selected=true]')].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]")).map(n=>n.dataset.workTab)`,
      ),
    ) === JSON.stringify([id]);
  await until(() => active(tabId), "exact initial fixture repo active");
  const layout = () =>
    dom(`const visible=n=>n.getClientRects().length>0&&getComputedStyle(n).visibility==="visible"&&!n.closest("[hidden]");
    const items=[...document.querySelectorAll('button.work-layout-toggle')].filter(visible);
    return {count:items.length,mode:items[0]?.dataset.layout,stored:JSON.parse(localStorage.getItem("giteverything.work-tab-layout")??"null")};`);
  const initial = (await layout()).mode;
  const modes = ["horizontal", "vertical", "compact"];
  assert.ok(modes.includes(initial));
  // Exercise the actual cycle and real localStorage mirror; keep repo identity.
  let current = initial;
  for (let i = 0; i < 3; i++) {
    await click(`button.work-layout-toggle[data-layout="${current}"]`);
    current = modes[(modes.indexOf(current) + 1) % 3];
    await until(
      async () => layoutReady(await layout(), current) && (await active(tabId)),
      "actual layout + persisted mirror " + current,
    );
    await screenshot("native-app-layout-" + current);
  }
  assert.equal(current, initial);
  // Palette affordance is visible in vertical layouts. Use its actual native
  // click; do not claim an OS-global shortcut from embedded element key input.
  for (let i = 0; i < 3 && current !== "vertical"; i++) {
    await click(`button.work-layout-toggle[data-layout="${current}"]`);
    current = modes[(modes.indexOf(current) + 1) % 3];
    await until(
      async () => layoutReady(await layout(), current) && (await active(tabId)),
      "vertical layout before palette",
    );
  }
  assert.equal(current, "vertical");
  await click('button[aria-label="Command palette"]');
  const search = '[role="dialog"] input[aria-label="Search commands"]';
  const palette = () =>
    dom(`const visible=n=>n.getClientRects().length>0&&getComputedStyle(n).visibility==="visible"&&!n.closest("[hidden]");
    const items=[...document.querySelectorAll(${JSON.stringify(search)})].filter(visible),n=items[0];
    return {visibleInputs:items.length,focused:document.activeElement===n,documentFocused:document.hasFocus(),value:n?.value,start:n?.selectionStart,end:n?.selectionEnd,
    highlighted:[...document.querySelectorAll('[role="dialog"] [data-highlighted=true]')].filter(visible).map(b=>b.querySelector('span')?.textContent.trim())};`);
  await until(
    async () => paletteReady(await palette(), ""),
    "actual command palette focus",
  );
  const id = await click(search);
  const send = async (text, expected, selection = false) => {
    guard();
    assert.ok(
      paletteReady(await palette(), expected, selection),
      "Only exact focused input may receive embedded element keys",
    );
    await api("POST", "/element/" + id + "/value", { text, value: [...text] });
  };
  await send("open settings", "");
  await until(async () => {
    const s = await palette();
    return (
      paletteReady(s, "open settings") &&
      JSON.stringify(s.highlighted) === JSON.stringify(["Open settings"]) &&
      (await active(tabId))
    );
  }, "embedded WebDriver types exact search, no workspace action");
  await screenshot("native-app-palette-query");
  // Prove real native WebView selection state rather than assuming driver
  // special-key support. Never use /clear or edit DOM state.
  const mod = platform === "macOS" ? "\uE03D" : "\uE009";
  await send(mod + "a\uE000", "open settings");
  await until(
    async () => paletteReady(await palette(), "open settings", true),
    "embedded Mod+A exact input selection",
  );
  // Enter dispatch via selected element in embedded driver, guarded immediately
  // before. If platform driver can't send this key, fail the candidate honestly.
  await send("\uE007", "open settings", true);
  await until(
    async () =>
      (await palette()).visibleInputs === 0 && (await active("settings")),
    "embedded Enter executes exact highlighted Open settings",
  );
  await screenshot("native-app-palette-settings");
  record(
    "GE-APP-008",
    "actual embedded WebView palette focus typing selection and Enter",
    {
      actualNativeWebview: true,
      platform,
      exactCommand: "Open settings",
      embeddedElementKeys: true,
      osGlobalShortcut: false,
      screenshots: [
        "native-app-palette-query.png",
        "native-app-palette-settings.png",
      ],
    },
  );
  // Appearance itself must reflect the currently selected workspace mode.
  await click(
    'nav[aria-label="Settings sections"] button[data-rail-item="appearance"]',
  );
  const picked = () =>
    dom(
      `return [...document.querySelectorAll('input[type=radio]')].filter(n=>n.checked&&["horizontal","vertical","compact"].includes(n.value)&&n.getClientRects().length>0&&!n.closest("[hidden]")).map(n=>n.value)`,
    );
  await until(
    async () => JSON.stringify(await picked()) === JSON.stringify(["vertical"]),
    "actual Appearance picker mirrors workspace layout",
  );
  const disk = () =>
    JSON.parse(readFileSync(path.join(profile, "settings.json"), "utf8"))
      .settings;
  const zoom = () =>
    dom(`const groups=[...document.querySelectorAll('[role=group][aria-labelledby]')].filter(n=>{
    const labels=(n.getAttribute('aria-labelledby')||"").split(/\\s+/).map(id=>document.getElementById(id)?.textContent.trim());
    return labels.includes("Interface zoom")&&n.getClientRects().length>0&&!n.closest("[hidden]");
  }); const g=groups[0],status=g?.querySelector('[role=status]');
  return {groups:groups.length,status:status?.textContent.trim().replace(/\\s+/g," "),outLabel:g?.querySelector('button[aria-label="Zoom out"]')?.getAttribute("aria-label"),inLabel:g?.querySelector('button[aria-label="Zoom in"]')?.getAttribute("aria-label"),
    resetLabel:document.querySelector('button[aria-label="Reset zoom"]')?.getAttribute("aria-label"),width:innerWidth,height:innerHeight};`);
  await until(
    async () => zoomReady(await zoom(), 1, 1),
    "actual initial zoom stepper at 100%",
  );
  const before = await zoom();
  // Scroll solely to frame real controls; no input state is changed by DOM JS.
  const frame = async (selector) =>
    dom(
      "document.querySelector(arguments[0])?.scrollIntoView({block:'center'});return true",
      [selector],
    );
  const outButton = 'button[aria-label="Zoom out"]',
    reset = 'button[aria-label="Reset zoom"]';
  await frame(outButton);
  await click(outButton);
  await until(
    async () => zoomReady(await zoom(), 0.9, disk().zoom, before.width),
    "native zoom out applies actual viewport and disk value",
  );
  await frame(outButton);
  await screenshot("native-app-zoom90");
  // Real tab switch away and back exercises the authoritative mirror of applied
  // settings in this native WebView; does not imply process-restart persistence.
  await press("xpath", `//*[@data-work-tab='${tabId}']`);
  await until(() => active(tabId), "exact prior fixture checkout");
  await click('[data-work-tab="settings"]');
  await until(() => active("settings"), "actual Settings tab reopened");
  await click(
    'nav[aria-label="Settings sections"] button[data-rail-item="appearance"]',
  );
  await until(
    async () =>
      layoutReady(await layout(), "vertical") &&
      JSON.stringify(await picked()) === JSON.stringify(["vertical"]) &&
      zoomReady(await zoom(), 0.9, disk().zoom),
    "reopened native settings reflect persisted layout and zoom",
  );
  await frame(reset);
  await click(reset);
  await until(
    async () => zoomReady(await zoom(), 1, disk().zoom),
    "native reset persisted 100%",
  );
  await frame(outButton);
  await screenshot("native-app-zoom100");
  guard();
  record(
    "GE-NAT-008",
    "actual embedded WebView named zoom controls change viewport and isolated disk preference",
    {
      platform,
      nativeWebview: true,
      zoomLevels: [0.9, 1],
      verifiedViewportGrowth: true,
      accessibleLabelAndStatus: true,
      actualDiskSave: true,
      physicalReader: false,
      osGlobalShortcut: false,
      screenshots: ["native-app-zoom90.png", "native-app-zoom100.png"],
    },
  );
  // Restore original mode and leave same fixture repo active before subsequent native Git journeys.
  for (let i = 0; i < 3 && current !== initial; i++) {
    await click(`button.work-layout-toggle[data-layout="${current}"]`);
    current = modes[(modes.indexOf(current) + 1) % 3];
    await until(
      async () => layoutReady(await layout(), current),
      "restore original layout",
    );
  }
  assert.equal(current, initial);
  await press("xpath", `//*[@data-work-tab='${tabId}']`);
  await until(() => active(tabId), "restore exact fixture repo tab");
  guard();
  // GE-APP-003's matrix currently renderer/contract only; do not emit an
  // additional native case ID. Include this exact preference proof as details.
  record(
    "GE-APP-008",
    "native layout cycle settings mirror and tab return preserve exact fixture",
    {
      platform,
      allModes: modes,
      restored: initial,
      actualWebviewLocalStorage: true,
      settingsTabReactivation: true,
      coreGitUnchanged: true,
      screenshots: modes.map((m) => "native-app-layout-" + m + ".png"),
    },
  );
}
