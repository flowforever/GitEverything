// Independent native supplemental repository library journey. Execute only
// after real local file-only Clone has registered the second isolated repo.
// GUI via WebDriver clicks/keys, read-only DOM and private persisted profile;
// no product writes, fake events, remote providers, or installed-package claim.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createNativeClick } from "./e2e-native-click.mjs";
import {
  exactPath,
  fixtureGit,
  fixtureSnapshot,
} from "./e2e-native-git-gap-fixtures.mjs";
import { safeProfile } from "./e2e-native-profile-restart.mjs";
import { assertSupplementalIsolation } from "./e2e-native-supplemental.mjs";

export const exactPaths = (actual, expected) =>
  Array.isArray(actual) &&
  actual.length === expected.length &&
  new Set(actual).size === actual.length &&
  JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort());
export function validFilterGeometry(before, after) {
  return (
    before?.rect?.length === 4 &&
    after?.rect?.length === 4 &&
    before.rect.every(
      (x, i) => Number.isFinite(x) && Math.abs(x - after.rect[i]) <= 2,
    ) &&
    after.hintHidden === true &&
    after.visibleInputs === 1
  );
}
const filter = 'input[aria-label="Filter repositories"]';
const prefKey = "gitdesktop:repositories-layout-v1";
const row = (p) => "[data-repo-path=" + JSON.stringify(p) + "]";
const tab = (p) =>
  "[data-work-tab=" + JSON.stringify(JSON.stringify(["repository", p])) + "]";
const menu = (text) =>
  '//*[@role="menuitem" and normalize-space(.)=' + JSON.stringify(text) + "]";

export async function testNativeRepoLibrary({
  api,
  dom,
  until,
  repo,
  out,
  record,
}) {
  assertSupplementalIsolation();
  const root = realpathSync(path.join(process.env.GE_NATIVE_DIR, "home"));
  assert.equal(repo, path.join(root, "FixtureCheckout"));
  const clone = path.join(root, "FixtureCloneParent", "FixtureCloneSource");
  const bare = path.join(root, "FixtureCloneSource.git");
  for (const p of [
    root,
    repo,
    path.join(repo, ".git"),
    clone,
    path.join(clone, ".git"),
    bare,
  ])
    exactPath(p);
  const expected = [repo, clone],
    files = ["e2e-file.txt", "native-clone-proof.txt"];
  const snapshots = () => expected.map((p, i) => fixtureSnapshot(p, files[i]));
  const before = snapshots(),
    bareRefs = fixtureGit(
      bare,
      "for-each-ref",
      "--format=%(refname) %(objectname)",
    );
  const guard = () => {
    assert.deepEqual(snapshots(), before);
    assert.equal(
      fixtureGit(bare, "for-each-ref", "--format=%(refname) %(objectname)"),
      bareRefs,
    );
  };
  guard();
  const click = createNativeClick({
    api,
    dom,
    until,
    guard,
    label: "repository library",
  });
  const css = (selector) => click("css selector", selector);
  const text = (value) => click("xpath", menu(value));
  const active = () =>
    dom(
      "return [...document.querySelectorAll('[data-work-tab][aria-selected=true]')].map(n=>n.getAttribute('data-work-tab'))",
    );
  const list = () =>
    dom(
      "return [...document.querySelectorAll('#repo-list-listbox [data-repo-path]')].filter(n=>n.getClientRects().length>0).map(n=>n.getAttribute('data-repo-path'))",
    );
  const exactList = () =>
    until(
      async () => exactPaths(await list(), expected),
      "exact unique two native registered repo rows",
    );
  const openLibrary = async () => {
    await css('[data-work-tab="repositories"]');
    await until(
      async () =>
        JSON.stringify(await active()) === JSON.stringify(["repositories"]),
      "native Repositories active",
    );
  };
  const pref = () =>
    dom(
      "return JSON.parse(localStorage.getItem(" +
        JSON.stringify(prefKey) +
        ")||'null')",
    );
  const pressed = (layout) =>
    dom(
      "return document.querySelector(" +
        JSON.stringify('button[aria-label="' + layout + '"]') +
        ")?.getAttribute('aria-pressed')==='true'",
    );
  const screenshot = async (name) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
    );
    writeFileSync(path.join(out, name + ".png"), png);
  };
  const key = async (...keys) => {
    guard();
    assert.equal(await dom("return document.hasFocus()"), true);
    const r = spawnSync("xdotool", ["key", "--clearmodifiers", ...keys], {
      encoding: "utf8",
      timeout: 15000,
    });
    assert.equal(r.status, 0, r.stderr);
  };
  const sendText = async (selector, value) => {
    const id = await css(selector);
    const r = await api("POST", "/element/" + id + "/value", {
      text: value,
      value: [...value],
    });
    assert.ok(r === null || r === undefined || typeof r === "object");
    await until(
      () =>
        dom(
          "return document.querySelector(" +
            JSON.stringify(selector) +
            ")?.value===" +
            JSON.stringify(value),
        ),
      "exact actual input text",
    );
  };
  const clear = async (selector) => {
    await css(selector);
    await key("ctrl+a");
    await until(
      () =>
        dom(
          "const n=document.querySelector(" +
            JSON.stringify(selector) +
            ");return n===document.activeElement&&n.selectionStart===0&&n.selectionEnd===n.value.length",
        ),
      "exact focused text selection",
    );
    await key("BackSpace");
    await until(
      () =>
        dom(
          "return document.querySelector(" +
            JSON.stringify(selector) +
            ")?.value===''",
        ),
      "actual clear",
    );
  };
  const profile = safeProfile(
    realpathSync(process.env.GE_NATIVE_DIR),
    await api("POST", "/execute/async", {
      script:
        "const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",
      args: [],
    }),
  );
  const settings = () =>
    JSON.parse(readFileSync(path.join(profile, "settings.json"), "utf8"))
      .settings;
  const exactRecent = () =>
    exactPaths(
      settings().recentRepos.map((x) => x.path),
      expected,
    );
  await openLibrary();
  await exactList();
  assert.equal(await pressed("Grid"), true, "fresh Grid default");
  const geometry = () =>
    dom(
      "const i=document.querySelector(" +
        JSON.stringify(filter) +
        "),r=i.getBoundingClientRect(),h=document.getElementById(i.getAttribute('aria-describedby'))?.getBoundingClientRect();return {rect:[r.x,r.y,r.width,r.height],hintHidden:!!h&&h.width<=1&&h.height<=1,visibleInputs:[...document.querySelectorAll(" +
        JSON.stringify(filter) +
        ")].filter(n=>n.getClientRects().length>0).length}",
    );
  const geo = await geometry();
  await sendText(filter, "FixtureCloneSource");
  await until(
    async () => exactPaths(await list(), [clone]),
    "exact one search match",
  );
  assert.equal(validFilterGeometry(geo, await geometry()), true);
  await clear(filter);
  await exactList();
  assert.equal(validFilterGeometry(geo, await geometry()), true);
  await css('button[aria-label="List"]');
  await until(
    async () => (await pressed("List")) && (await pref())?.layout === "list",
    "native List preference persisted",
  );
  await css(tab(repo));
  await openLibrary();
  await exactList();
  assert.equal(await pressed("List"), true);
  await css('button[aria-label="Grid"]');
  await until(
    async () => (await pressed("Grid")) && (await pref())?.layout === "grid",
    "native Grid choice persisted",
  );
  guard();
  await screenshot("native-repository-layout-search");
  record(
    "GE-REP-003",
    "actual native Grid default, List/Grid selection persisted and restored across tab remount; search exact geometry stable and accessible hint hidden",
    { paths: expected, stableInput: true, restartNotClaimed: true },
  );

  const pinState = async (pinned) =>
    dom(
      "const r=document.querySelector(" +
        JSON.stringify(row(clone)) +
        "),g=document.querySelector('[data-pinned-group=true]'),l=document.querySelector('#repo-list-listbox');return " +
        (pinned
          ? "!!r&&!!g&&g===l.firstElementChild&&g.contains(r)"
          : "!!r&&(!g||!g.contains(r))"),
    );
  const menuFor = async (p, name) => {
    await css(
      row(p) +
        " button[aria-label=" +
        JSON.stringify("Actions for " + name) +
        "]",
    );
  };
  await menuFor(clone, "FixtureCloneSource");
  await text("Pin repository");
  await until(
    async () =>
      (await pinState(true)) &&
      exactRecent() &&
      settings().recentRepos.find((x) => x.path === clone)?.pinned === true,
    "native Pin persisted exact top group",
  );
  await exactList();
  await css('button[aria-label="Collapse all folders"]');
  await until(
    async () =>
      (await list()).length === 0 &&
      (await pref())?.collapsedFolders?.length > 0,
    "actual collapse all",
  );
  await css('button[aria-label="Expand all folders"]');
  await exactList();
  assert.equal(await pinState(true), true);
  await css('button[aria-label="List"]');
  await exactList();
  assert.equal(await pinState(true), true);
  await menuFor(clone, "FixtureCloneSource");
  await text("Unpin repository");
  await until(
    async () =>
      (await pinState(false)) &&
      settings().recentRepos.find((x) => x.path === clone)?.pinned !== true,
    "native Unpin persisted exact original group",
  );
  await exactList();
  guard();
  await screenshot("native-repository-pin-fold");
  record(
    "GE-REP-004",
    "actual native Pin/Unpin persisted exact repo path, top collapsible group without duplicates, Collapse/Expand all and Grid/List shared group",
    { pinnedPath: clone, noDuplicate: true, restartNotClaimed: true },
  );

  // Native focused filter keyboard landing. The two rows are actual distinct
  // checkouts. Both current and linked target selection require exact identity;
  // no direct store navigation or synthetic DOM click.
  await css('button[aria-label="Grid"]');
  await exactList();
  await css(filter);
  await key("Down");
  const selectedPath = () =>
    dom(
      "const n=document.querySelector(" +
        JSON.stringify(filter) +
        "),id=n.getAttribute('aria-activedescendant'),r=id&&document.getElementById(id);return r?.closest('[data-repo-path]')?.getAttribute('data-repo-path')||null",
    );
  const first = await until(
    selectedPath,
    "actual native Grid first focused row",
  );
  assert.ok(expected.includes(first));
  await key("Down");
  const second = await until(async () => {
    const p = await selectedPath();
    return p !== first && p;
  }, "actual native Grid down focus next distinct row");
  assert.ok(expected.includes(second));
  await key("Return");
  await until(
    async () =>
      JSON.stringify(await active()) ===
      JSON.stringify([JSON.stringify(["repository", second])]),
    "exact native Enter repo target",
  );
  guard();
  await openLibrary();
  await exactList();
  await sendText(filter, "FixtureCheckout");
  await until(
    async () =>
      exactPaths(await list(), [repo]) && (await selectedPath()) === repo,
    "exact filtered primary row",
  );
  await key("Shift+Return");
  await until(
    async () =>
      JSON.stringify(await active()) ===
      JSON.stringify([JSON.stringify(["repository", repo])]),
    "exact native Shift+Enter primary",
  );
  guard();
  await screenshot("native-repository-keyboard-exact");
  record(
    "GE-REP-005",
    "actual native Grid arrows focus distinct repo paths; Enter opens selected exact checkout, Shift+Enter opens isolated main",
    { first, second, main: repo, linkedRememberedRouteNotClaimed: true },
  );

  await openLibrary();
  await exactList();
  await menuFor(clone, "FixtureCloneSource");
  await text("Create alias…");
  const aliasInput = '[data-slot="dialog-content"][data-open] input';
  await sendText(aliasInput, "FixtureAliasNative");
  await click(
    "xpath",
    '//*[@data-slot="dialog-content" and @data-open]//button[normalize-space(.)="Save"]',
  );
  await until(
    async () =>
      settings().recentRepos.find((x) => x.path === clone)?.alias ===
        "FixtureAliasNative" &&
      (await dom(
        "return document.querySelector(" +
          JSON.stringify(row(clone)) +
          ")?.innerText.includes('FixtureAliasNative')",
      )),
    "exact alias stored and shown for selected clone",
  );
  assert.equal(
    settings().recentRepos.find((x) => x.path === repo)?.alias ?? "",
    "",
  );
  guard();
  await screenshot("native-repository-alias");
  record(
    "GE-REP-006",
    "actual native alias persists only exact clone path and does not change the original Git identity or sibling",
    { clone, original: repo, platformExternalActionsNotClaimed: true },
  );
}
