// Native Linux process restart journey. Call after the native runner opens an
// exact isolated fixture. A normal product close (Alt+F4 with close-to-tray
// disabled in Settings) must exit the old native process before relaunch.
// The product restores the recent repo registration, not open tabs; the
// user explicitly reopens the exact checkout from Repositories.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { createNativeClick } from "./e2e-native-click.mjs";

export function parseProcessStart(stat, pid) {
  // /proc/<pid>/stat: comm may contain spaces and parentheses. Starttime is
  // field 22, after the final ')' ending field 2, not a naïve split.
  const end = stat.lastIndexOf(")");
  assert.ok(end > 0 && stat.startsWith(pid + " ("));
  const fields = stat
    .slice(end + 2)
    .trim()
    .split(/\s+/);
  assert.match(fields[19] ?? "", /^\d+$/);
  return { pid, start: fields[19], state: fields[0] };
}

export function fixtureProcesses({ root, bin, proc = "/proc" }) {
  const result = [];
  for (const name of readdirSync(proc)) {
    if (!/^\d+$/.test(name)) continue;
    const dir = path.join(proc, name);
    try {
      // Inspect env and stat only for exact private fixture executable.
      if (readlinkSync(path.join(dir, "exe")) !== bin) continue;
      const env = new Map(
        readFileSync(path.join(dir, "environ"), "utf8")
          .split("\0")
          .filter(Boolean)
          .map((s) => {
            const i = s.indexOf("=");
            return [s.slice(0, i), s.slice(i + 1)];
          }),
      );
      assert.equal(env.get("HOME"), path.join(root, "home"));
      assert.equal(env.get("XDG_CONFIG_HOME"), path.join(root, "config"));
      assert.equal(env.get("XDG_DATA_HOME"), path.join(root, "data"));
      const identity = parseProcessStart(
        readFileSync(path.join(dir, "stat"), "utf8"),
        name,
      );
      if (identity.state !== "Z") result.push(identity);
    } catch (error) {
      // Process could have exited while reading /proc. Never suppress fixture
      // ownership assertions or read permission errors on a matching process.
      if (error?.code === "ENOENT" || error?.code === "ESRCH") continue;
      if (
        error?.code === "EACCES" &&
        (() => {
          try {
            return readlinkSync(path.join(dir, "exe")) !== bin;
          } catch {
            return true;
          }
        })()
      )
        continue;
      throw error;
    }
  }
  return result;
}
export function newProcessIdentity(old, list) {
  return (
    list.length === 1 &&
    (list[0].pid !== old.pid || list[0].start !== old.start)
  );
}
export function exactRecent(settings, repo) {
  return (
    Array.isArray(settings?.recentRepos) &&
    settings.recentRepos.length === 1 &&
    settings.recentRepos[0]?.path === repo
  );
}
export function safeProfile(root, candidate) {
  assert.equal(typeof candidate, "string");
  const resolved = realpathSync(candidate);
  const rel = path.relative(realpathSync(root), resolved);
  assert.ok(
    rel &&
      rel !== ".." &&
      !rel.startsWith(".." + path.sep) &&
      !path.isAbsolute(rel),
  );
  return resolved;
}

// After the verified hosted 52046479640 failure, do not reuse WebKitDriver
// pointer coordinates at restored 90% zoom. The failed screenshot showed My
// Work still selected despite the pre-click DOM hit identifying Repositories.
// This is a distinct native keyboard journey (not a claim that pointer click
// works or that the product lost its persisted registration).
export function exactRepositoryRow(s, repo, selected = false) {
  if (
    !(
      s?.active?.length === 1 &&
      s.active[0] === "repositories" &&
      s.rows?.length === 1 &&
      s.rows[0].path === repo &&
      s.rows[0].options === 1
    )
  )
    return false;
  return (
    !selected ||
    (s.rows[0].selected === true &&
      typeof s.rows[0].id === "string" &&
      s.rows[0].id.length > 0 &&
      s.filter?.activeDescendant === s.rows[0].id)
  );
}

export async function reopenDurableRepositoryByKeys({
  snapshot,
  key,
  until,
  repo,
  observe = () => {},
  capture = () => {},
}) {
  const sample = async (stage) => {
    const s = await snapshot();
    observe(stage, s);
    return s;
  };
  const before = await sample("before");
  assert.equal(before.repositoryTabs, 1, "exact visible Repositories tab");
  assert.equal(
    before.repositoryBinding,
    "Control+T",
    "use configured Show repositories shortcut",
  );
  assert.equal(before.documentFocused, true);
  await key("ctrl+t");
  await until(
    async () => exactRepositoryRow(await sample("repositories"), repo),
    "actual Ctrl+T selects Repositories and exact durable registration",
  );
  const ready = await sample("row-before-keyboard");
  assert.equal(ready.filters, 1);
  assert.equal(
    ready.filter?.binding,
    "Control+F",
    "use configured focus-filter keyboard shortcut",
  );
  await key("ctrl+f");
  await until(async () => {
    const s = await sample("filter-focused");
    return (
      exactRepositoryRow(s, repo) &&
      s.filters === 1 &&
      s.filter?.focused === true &&
      s.documentFocused === true &&
      s.filter?.value === ""
    );
  }, "exact native Repositories filter focus with empty query");
  await key("Down");
  await until(async () => {
    const s = await sample("exact-selection");
    return (
      exactRepositoryRow(s, repo, true) &&
      s.filter?.focused === true &&
      s.documentFocused === true
    );
  }, "native Down selects exact registered repo with matching active descendant");
  await capture();
  // Re-check all identities before Enter, never trigger the wrong row.
  const selected = await sample("before-enter");
  assert.ok(
    exactRepositoryRow(selected, repo, true) &&
      selected.filter?.focused === true &&
      selected.documentFocused === true,
    "guard exact selected repo before native Enter",
  );
  await key("Return");
}

export async function testNativeProfileRestart({
  call,
  getSession,
  setSession,
  until,
  git,
  repo,
  out,
  record,
}) {
  assert.equal(process.platform, "linux");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.RUNNER_OS, "Linux");
  assert.ok(process.env.DISPLAY);
  const root = realpathSync(process.env.GE_NATIVE_DIR);
  const bin = realpathSync(process.env.GE_NATIVE_BIN);
  assert.equal(bin, path.join(root, "gitdesktop"));
  const checkout = realpathSync(repo);
  assert.equal(checkout, path.join(root, "home", "FixtureCheckout"));
  assert.equal(repo, checkout);
  const beforeGit = [
    git("rev-parse", "HEAD"),
    git("write-tree"),
    git("status", "--porcelain"),
    git("stash", "list"),
  ];
  const dirtyFiles = git("diff", "--name-only").split("\n").filter(Boolean);
  assert.equal(
    dirtyFiles.length,
    1,
    "Test requires one exact unstaged fixture path",
  );
  const changed = dirtyFiles[0];
  const file = realpathSync(path.join(repo, changed));
  assert.equal(
    path.dirname(file),
    repo,
    "Use only one root-level synthetic changed file",
  );
  const original = readFileSync(file);
  const guard = () => {
    assert.equal(realpathSync(repo), checkout);
    assert.deepEqual(
      [
        git("rev-parse", "HEAD"),
        git("write-tree"),
        git("status", "--porcelain"),
        git("stash", "list"),
      ],
      beforeGit,
    );
    assert.deepEqual(readFileSync(file), original);
  };
  const processes = () => fixtureProcesses({ root, bin });
  const initial = processes();
  assert.equal(
    initial.length,
    1,
    "Only exact native fixture process may be controlled",
  );
  const previous = initial[0];
  const api = (method, endpoint, body) =>
    call(method, "/session/" + getSession() + endpoint, body);
  const dom = (script, args = []) =>
    api("POST", "/execute/sync", { script, args });
  const nativeClick = createNativeClick({
    api,
    dom,
    until,
    guard,
    label: "profile restart",
  });
  const click = (selector) => nativeClick("css selector", selector);
  const xd = (...args) => {
    const result = spawnSync("xdotool", args, {
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const key = async (chord, id) => {
    guard();
    const list = processes();
    assert.deepEqual(
      list.map((p) => [p.pid, p.start]),
      [[id.pid, id.start]],
      "Refuse keyboard if fixture process identity changed",
    );
    assert.equal(await dom("return document.hasFocus()"), true);
    assert.equal(
      xd("getwindowpid", xd("getactivewindow")),
      id.pid,
      "Refuse keys to nonfixture foreground window",
    );
    xd("key", "--clearmodifiers", chord);
  };
  const profilePath = async () =>
    safeProfile(
      root,
      await api("POST", "/execute/async", {
        script:
          "const done=arguments[arguments.length-1]; window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",
        args: [],
      }),
    );
  const profile = await profilePath();
  const disk = () =>
    JSON.parse(readFileSync(path.join(profile, "settings.json"), "utf8"))
      .settings;
  const settings = await until(() => {
    const s = disk();
    return exactRecent(s, repo) && s;
  }, "exact isolated registered repo before restart");
  assert.equal(
    settings.closeToTray,
    true,
    "Fresh hosted fixture starts close-to-tray on",
  );
  const selected = () =>
    dom(
      `return [...document.querySelectorAll('[data-work-tab][aria-selected=true]')].filter(n=>n.getClientRects().length>0&&!n.closest('[hidden]')).map(n=>n.dataset.workTab)`,
    );
  const active = async (id) =>
    JSON.stringify(await selected()) === JSON.stringify([id]);
  const tabId = JSON.stringify(["repository", repo]);
  const repoTab = async () =>
    dom(
      `return [...document.querySelectorAll('[data-work-tab]')].filter(n=>n.dataset.workTab===arguments[0]&&n.getClientRects().length>0&&!n.closest('[hidden]')).length`,
      [tabId],
    );
  const reopened = async () =>
    (await active(tabId)) &&
    (await repoTab()) === 1 &&
    (await dom(
      `return [...document.querySelectorAll('[data-row]')].some(n=>n.getAttribute('data-row')===arguments[0]&&n.getClientRects().length>0&&!n.closest('[hidden]'))`,
      ["unstaged:" + changed],
    ));
  const screenshot = async (name) => {
    const value = await api("GET", "/screenshot");
    assert.equal(typeof value, "string");
    const bytes = Buffer.from(value, "base64");
    assert.ok(
      bytes.length > 100 &&
        bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
    );
    writeFileSync(path.join(out, name + ".png"), bytes);
  };
  await until(
    reopened,
    "one exact fixture repo tab with unstaged file before restart",
  );
  await key("ctrl+comma", previous);
  await until(() => active("settings"), "native open Settings");
  await click(
    'nav[aria-label="Settings sections"] button[data-rail-item="general"]',
  );
  await nativeClick(
    "xpath",
    "//label[normalize-space(.)='Keep running in the tray when the window is closed']",
  );
  await nativeClick("xpath", "//button[normalize-space(.)='Save changes']");
  await until(
    () => disk().closeToTray === false,
    "actual General preference saved",
  );
  // One event-loop turn after the persisted setting, for the native tray mirror.
  await until(
    () =>
      dom(
        `return ![...document.querySelectorAll("button")].some(n=>n.textContent.trim()==="Save changes"&&n.getClientRects().length>0&&!n.closest("[hidden]"))`,
      ),
    "Settings save footer retires",
  );
  await click(
    'nav[aria-label="Settings sections"] button[data-rail-item="appearance"]',
  );
  const layout = () =>
    dom(
      `const n=document.querySelector('button.work-layout-toggle');return {mode:n?.dataset.layout,stored:JSON.parse(localStorage.getItem("giteverything.work-tab-layout")??"null")}`,
    );
  const initialLayout = (await layout()).mode;
  assert.ok(["horizontal", "vertical", "compact"].includes(initialLayout));
  // Pick compact to demonstrate native profile's real WebView storage survives.
  for (let i = 0; i < 3 && (await layout()).mode !== "compact"; i++) {
    const mode = (await layout()).mode;
    await click(`button.work-layout-toggle[data-layout="${mode}"]`);
    await until(
      async () => (await layout()).mode !== mode,
      "layout toggle lands",
    );
  }
  const compact = async () => {
    const s = await layout();
    return (
      s.mode === "compact" &&
      s.stored?.vertical === true &&
      s.stored?.railCollapsed === true
    );
  };
  await until(compact, "native compact layout persisted");
  const initialZoom = disk().zoom;
  assert.equal(initialZoom, 1, "Fresh hosted fixture zoom is 100%");
  await key("ctrl+minus", previous);
  await until(() => disk().zoom === 0.9, "actual 90% setting saved");
  const zoomStatus = () =>
    dom(
      `return [...document.querySelectorAll('[role=status]')].some(n=>n.textContent.trim().replace(/\\s+/g," ")==="Zoom 90%"&&n.getClientRects().length>0&&!n.closest("[hidden]"))`,
    );
  await until(zoomStatus, "actual applied 90% status");
  await screenshot("native-profile-before-restart");
  // Close through the actual user's native shortcut, not driver kill/IPC.
  guard();
  const oldSession = getSession();
  await key("Alt+F4", previous);
  await until(
    () => processes().length === 0,
    "graceful native fixture process exits",
    30000,
  );
  guard();
  assert.equal(disk().closeToTray, false);
  assert.equal(disk().zoom, 0.9);
  assert.ok(exactRecent(disk(), repo));
  // The window is already gone. A stale WebDriver session may have retired
  // itself; attempt exact DELETE once, then only proceed if the driver is ready.
  try {
    await call("DELETE", "/session/" + oldSession);
  } catch (error) {
    console.log("Native old session retirement:", String(error.message));
  }
  setSession(null);
  await until(
    async () => (await call("GET", "/status"))?.ready,
    "driver ready for fresh native session",
    30000,
  );
  assert.equal(processes().length, 0);
  const launch = path.join(root, "launch");
  const init = await call("POST", "/session", {
    capabilities: { alwaysMatch: { "tauri:options": { application: launch } } },
  });
  assert.ok(init.sessionId && init.sessionId !== oldSession);
  setSession(init.sessionId);
  const next = await until(
    () => {
      const list = processes();
      return newProcessIdentity(previous, list) && list[0];
    },
    "new actual fixture process",
    30000,
  );
  await until(
    () =>
      dom(
        "return Boolean(window.__TAURI_INTERNALS__)&&document.readyState==='complete'",
      ),
    "new native WebView",
    35000,
  );
  assert.equal(
    await profilePath(),
    profile,
    "new native process resolves same AppData",
  );
  await until(
    compact,
    "actual persisted compact preference after process restart",
  );
  assert.equal(disk().zoom, 0.9);
  assert.ok(exactRecent(disk(), repo));
  const repositorySnapshot = () =>
    dom(`const visible=n=>!!n&&n.getClientRects().length>0&&getComputedStyle(n).visibility==="visible"&&!n.closest("[hidden]");
    const tabs=[...document.querySelectorAll('[data-work-tab="repositories"]')].filter(visible);
    const fields=[...document.querySelectorAll('input[aria-label="Filter repositories"]')].filter(visible);
    const f=fields[0];
    return {documentFocused:document.hasFocus(),repositoryTabs:tabs.length,repositoryBinding:tabs[0]?.getAttribute("aria-keyshortcuts"),
      active:[...document.querySelectorAll('[data-work-tab][aria-selected=true]')].filter(visible).map(n=>n.dataset.workTab),
      filters:fields.length,filter:f?{focused:f===document.activeElement,binding:f.getAttribute("aria-keyshortcuts"),value:f.value,activeDescendant:f.getAttribute("aria-activedescendant")}:null,
      rows:[...document.querySelectorAll('[data-repo-path]')].filter(visible).map(row=>{
        const options=[...row.querySelectorAll('[role=option]')].filter(visible),o=options[0];
        return {path:row.getAttribute("data-repo-path"),options:options.length,id:o?.id,selected:o?.getAttribute("aria-selected")==="true"};
      }),viewport:[innerWidth,innerHeight]};`);
  const observations = [];
  const openDurable = (attempt) =>
    reopenDurableRepositoryByKeys({
      snapshot: repositorySnapshot,
      key: (chord) => key(chord, next),
      until,
      repo,
      observe: (stage, state) => {
        observations.push({ attempt, stage, state });
        writeFileSync(
          path.join(out, "native-profile-restart-navigation.json"),
          JSON.stringify(observations, null, 2) + "\n",
        );
      },
      capture:
        attempt === 1
          ? () => screenshot("native-profile-restarted-repositories")
          : undefined,
    });
  await openDurable(1);
  await until(
    reopened,
    "actual recent repository reopens exact checkout and changed file",
    35000,
  );
  guard();
  // Reopen a second time; the same repo tab identity must not duplicate.
  await openDurable(2);
  await until(reopened, "exact reopened repo tab remains unique");
  assert.ok(exactRecent(disk(), repo));
  await screenshot("native-profile-reopened-checkout");
  record(
    "GE-APP-001",
    "real Linux app quit and fresh native process reopens exact durable checkout without duplicate tabs",
    {
      oldProcess: previous,
      newProcess: next,
      oldSessionRetired: true,
      exactRecent: true,
      userReopened: true,
      navigation:
        "actual configured Ctrl+T, Ctrl+F, Down and Enter keyboard route; pointer is not asserted",
      screenshots: [
        "native-profile-restarted-repositories.png",
        "native-profile-reopened-checkout.png",
      ],
    },
  );
  // Settings read must reflect actual applied level after restart, not just old
  // on-disk value; capture while the new native process owns the window.
  await key("ctrl+comma", next);
  await until(() => active("settings"), "Settings after native restart");
  // The same zoom-coordinate caveat applies to the settings rail. Walk actual
  // Tab focus until it reaches the selected General navigation item; its own
  // ArrowDown handler selects Appearance. Never focus/click through DOM JS.
  const settingsRail = () =>
    dom(`const visible=n=>!!n&&n.getClientRects().length>0&&getComputedStyle(n).visibility==="visible"&&!n.closest("[hidden]");
    const rails=[...document.querySelectorAll('nav[aria-label="Settings sections"]')].filter(visible);
    const r=rails[0];const selected=r?[...r.querySelectorAll('button[data-rail-item][aria-current=page]')].filter(visible):[];
    return {count:rails.length,active:selected.map(b=>b.dataset.railItem),focused:document.activeElement?.getAttribute("data-rail-item"),
      documentFocused:document.hasFocus(),focusInRail:!!r&&r.contains(document.activeElement)};`);
  await until(async () => {
    const s = await settingsRail();
    return s.count === 1 && s.active.length === 1 && s.active[0] === "general";
  }, "native fresh Settings opens General rail");
  for (let i = 0; i < 40; i++) {
    const s = await settingsRail();
    observations.push({ stage: "settings-rail-tab", state: s });
    writeFileSync(
      path.join(out, "native-profile-restart-navigation.json"),
      JSON.stringify(observations, null, 2) + "\n",
    );
    if (s.documentFocused && s.focusInRail && s.focused === "general") break;
    await key("Tab", next);
  }
  const general = await settingsRail();
  assert.ok(
    general.documentFocused &&
      general.focusInRail &&
      general.focused === "general",
    "exact General rail focus before ArrowDown",
  );
  await key("Down", next);
  await until(async () => {
    const s = await settingsRail();
    return (
      s.active.length === 1 &&
      s.active[0] === "appearance" &&
      s.focusInRail &&
      s.focused === "appearance"
    );
  }, "native keyboard selects Appearance");
  await until(zoomStatus, "new process applies persisted 90% zoom status");
  await screenshot("native-profile-restarted-settings");
  record(
    "GE-APP-002",
    "native profile restart preserves real persisted layout zoom and checkout registration",
    {
      sameNativeProfile: true,
      newProcess: true,
      compact: true,
      zoom: 0.9,
      screenshots: [
        "native-profile-before-restart.png",
        "native-profile-restarted-settings.png",
      ],
    },
  );
  // Restore initial shared-runner inputs via actual controls, not file writes.
  await key("ctrl+0", next);
  await until(
    async () =>
      disk().zoom === 1 &&
      (await dom(
        `return [...document.querySelectorAll('[role=status]')].some(n=>n.textContent.trim().replace(/\\s+/g," ")==="Zoom 100%"&&n.getClientRects().length>0&&!n.closest("[hidden]"))`,
      )),
    "restore actual 100% zoom status and disk value",
  );
  for (let i = 0; i < 3 && (await layout()).mode !== initialLayout; i++) {
    const mode = (await layout()).mode;
    await click(`button.work-layout-toggle[data-layout="${mode}"]`);
    await until(async () => (await layout()).mode !== mode, "restore layout");
  }
  assert.equal((await layout()).mode, initialLayout);
  await click(
    'nav[aria-label="Settings sections"] button[data-rail-item="general"]',
  );
  await nativeClick(
    "xpath",
    "//label[normalize-space(.)='Keep running in the tray when the window is closed']",
  );
  await nativeClick("xpath", "//button[normalize-space(.)='Save changes']");
  await until(
    () => disk().closeToTray === true,
    "restore original close-to-tray",
  );
  await nativeClick("xpath", `//*[@data-work-tab='${tabId}']`);
  await until(reopened, "return exact checkout for runner");
  guard();
}
