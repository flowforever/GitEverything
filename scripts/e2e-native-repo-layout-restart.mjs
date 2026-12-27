// Independent native process restart for Repositories List/Grid/fold memory.
// Actual product close and fresh driver session; no injected storage writes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createNativeClick } from "./e2e-native-click.mjs";
import { fixtureSnapshot } from "./e2e-native-git-gap-fixtures.mjs";
import {
  exactRecent,
  fixtureProcesses,
  newProcessIdentity,
  safeProfile,
} from "./e2e-native-profile-restart.mjs";
import { assertSupplementalIsolation } from "./e2e-native-supplemental.mjs";

export function exactLibraryMemory(s, mode, collapsed) {
  return (
    s?.layout === mode &&
    s?.stored?.layout === mode &&
    Array.isArray(s.stored.collapsedFolders) &&
    s.stored.collapsedFolders.length === collapsed &&
    s.rows === (collapsed ? 0 : 1) &&
    s?.expand === Boolean(collapsed) &&
    s?.repoSelected === true
  );
}

export async function testNativeRepoLayoutRestart({
  call,
  getSession,
  setSession,
  until,
  repo,
  out,
  record,
}) {
  assertSupplementalIsolation();
  const root = realpathSync(process.env.GE_NATIVE_DIR),
    bin = realpathSync(process.env.GE_NATIVE_BIN);
  assert.equal(repo, realpathSync(path.join(root, "home", "FixtureCheckout")));
  const before = fixtureSnapshot(repo, "e2e-file.txt");
  const guard = () =>
    assert.deepEqual(fixtureSnapshot(repo, "e2e-file.txt"), before);
  const processes = () => fixtureProcesses({ root, bin });
  const initial = processes();
  assert.equal(initial.length, 1);
  const previous = initial[0];
  const api = (method, endpoint, body) =>
    call(method, "/session/" + getSession() + endpoint, body);
  const dom = (script, args = []) =>
    api("POST", "/execute/sync", { script, args });
  const click = createNativeClick({
    api,
    dom,
    until,
    guard,
    label: "native repository layout restart",
  });
  const css = (s) => click("css selector", s);
  const key = async (chord, id) => {
    guard();
    assert.deepEqual(
      processes().map((p) => [p.pid, p.start]),
      [[id.pid, id.start]],
    );
    assert.equal(await dom("return document.hasFocus()"), true);
    const xd = (...args) => {
      const r = spawnSync("xdotool", args, {
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    assert.equal(xd("getwindowpid", xd("getactivewindow")), id.pid);
    xd("key", "--clearmodifiers", chord);
  };
  const profileResolve = async () =>
    safeProfile(
      root,
      await api("POST", "/execute/async", {
        script:
          "const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",
        args: [],
      }),
    );
  const profile = await profileResolve();
  const disk = () =>
    JSON.parse(readFileSync(path.join(profile, "settings.json"), "utf8"))
      .settings;
  assert.equal(exactRecent(disk(), repo), true);
  const state = () =>
    dom(
      "const r=document.querySelector('[data-work-tab=repositories]');return {repoSelected:r?.getAttribute('aria-selected')==='true',layout:document.querySelector('[aria-label=Grid][aria-pressed=true]')?'grid':document.querySelector('[aria-label=List][aria-pressed=true]')?'list':null,stored:JSON.parse(localStorage.getItem('gitdesktop:repositories-layout-v1')||'null'),rows:[...document.querySelectorAll('#repo-list-listbox [data-repo-path]')].filter(n=>n.getClientRects().length>0).length,expand:!!document.querySelector('button[aria-label=\"Expand all folders\"]')}",
    );
  const shot = async (name) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
    );
    writeFileSync(path.join(out, name + ".png"), png);
  };
  await key("ctrl+t", previous);
  await until(async () => {
    const s = await state();
    return s.repoSelected && s.layout === "grid" && s.rows === 1;
  }, "fresh actual Grid and exact repo row");
  await css('button[aria-label="List"]');
  await until(
    async () => exactLibraryMemory(await state(), "list", 0),
    "actual List choice persisted",
  );
  await css('button[aria-label="Collapse all folders"]');
  const collapsed = await until(async () => {
    const s = await state();
    return (
      exactLibraryMemory(s, "list", s.stored?.collapsedFolders?.length) &&
      s.rows === 0 &&
      s
    );
  }, "actual List collapsed preference");
  assert.ok(collapsed.stored.collapsedFolders.length > 0);
  await shot("native-repository-layout-before-restart");
  await key("ctrl+comma", previous);
  await until(
    () =>
      dom(
        "return document.querySelector('[data-work-tab=settings]')?.getAttribute('aria-selected')==='true'",
      ),
    "actual Settings selected",
  );
  await css(
    'nav[aria-label="Settings sections"] button[data-rail-item="general"]',
  );
  assert.equal(disk().closeToTray, true);
  await click(
    "xpath",
    "//label[normalize-space(.)='Keep running in the tray when the window is closed']",
  );
  await click("xpath", "//button[normalize-space(.)='Save changes']");
  await until(
    () => disk().closeToTray === false,
    "actual close-to-tray disabled",
  );
  const prior = getSession();
  await key("Alt+F4", previous);
  await until(
    () => processes().length === 0,
    "actual previous fixture app exits",
    30000,
  );
  guard();
  assert.equal(exactRecent(disk(), repo), true);
  try {
    await call("DELETE", "/session/" + prior);
  } catch (error) {
    console.log("Exact old session retirement:", String(error.message));
  }
  setSession(null);
  await until(
    async () => (await call("GET", "/status"))?.ready,
    "driver ready for new session",
    30000,
  );
  assert.equal(processes().length, 0);
  const init = await call("POST", "/session", {
    capabilities: {
      alwaysMatch: {
        "tauri:options": { application: path.join(root, "launch") },
      },
    },
  });
  assert.ok(init.sessionId && init.sessionId !== prior);
  setSession(init.sessionId);
  const next = await until(
    () => {
      const p = processes();
      return newProcessIdentity(previous, p) && p[0];
    },
    "actual new fixture process",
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
  assert.equal(await profileResolve(), profile);
  assert.equal(exactRecent(disk(), repo), true);
  await key("ctrl+t", next);
  await until(
    async () =>
      exactLibraryMemory(
        await state(),
        "list",
        collapsed.stored.collapsedFolders.length,
      ),
    "actual List and collapsed folders restored after process restart",
  );
  assert.deepEqual((await state()).stored, collapsed.stored);
  await shot("native-repository-layout-after-restart");
  await css('button[aria-label="Expand all folders"]');
  await until(
    async () => exactLibraryMemory(await state(), "list", 0),
    "actual expanded exact persisted repo row",
  );
  assert.equal(
    await dom(
      "return [...document.querySelectorAll('#repo-list-listbox [data-repo-path]')].some(n=>n.getAttribute('data-repo-path')===" +
        JSON.stringify(repo) +
        ")",
    ),
    true,
  );
  await css('button[aria-label="Grid"]');
  await until(
    async () => exactLibraryMemory(await state(), "grid", 0),
    "actual Grid choice restored by user",
  );
  guard();
  record(
    "GE-REP-003",
    "actual native process restart restores exact List layout and collapsed group preference, expanding shows exact retained checkout",
    { oldProcess: previous, newProcess: next, profileSame: true, repo },
  );
  record(
    "GE-REP-004",
    "actual native process restart restores exact collapse preference, real Expand all and Grid return preserve unique checkout",
    { oldProcess: previous, newProcess: next, repo },
  );
}
