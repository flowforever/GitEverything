// Real native local repo remote-origin classification and exact Review clone
// choice. Synthetic unresolvable .invalid origins are metadata only; runner
// network namespace has loopback only and Git file-only protocol. No provider
// account or real MR claim. All target paths isolated and registered by GUI.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  lstatSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { createNativeClick } from "./e2e-native-click.mjs";
import {
  exactPath,
  fixtureGit,
  fixtureSnapshot,
} from "./e2e-native-git-gap-fixtures.mjs";
import { safeProfile } from "./e2e-native-profile-restart.mjs";
import { exactPaths } from "./e2e-native-repo-library.mjs";
import { assertSupplementalIsolation } from "./e2e-native-supplemental.mjs";
export const sameOrigin = JSON.stringify([
  "forge-a.example.invalid",
  "team/commonrepo",
]);
export const otherOrigin = JSON.stringify([
  "forge-b.example.invalid:8443",
  "team/commonrepo",
]);
export function seedRepoIdentity(root, repo) {
  root = realpathSync(root);
  assert.equal(repo, path.join(root, "FixtureCheckout"));
  exactPath(repo);
  assert.equal(process.env.GIT_ALLOW_PROTOCOL, "file");
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  ])
    assert.ok(!process.env[key]);
  // Same unambiguous synthetic folder label used by the actual Auto Scan
  // lane. Both scenarios have separate private roots; this does not alias
  // owners. Native #76 OCR clicked the prior exact row, but its breadcrumb
  // visually confounded uppercase I with lowercase l.
  const parent = path.join(root, "FixtureScanParent");
  assert.equal(existsSync(parent), false);
  mkdirSync(parent);
  const file = "identity-proof.txt";
  const repos = ["Alpha", "Beta", "Gamma"].map((n) =>
    path.join(parent, n, "CommonRepo"),
  );
  for (let i = 0; i < repos.length; i++) {
    const p = repos[i];
    mkdirSync(p, { recursive: true });
    fixtureGit(p, "init", "-b", "main");
    for (const [k, v] of [
      ["user.name", "Native Identity Fixture"],
      ["user.email", "identity@example.invalid"],
      ["commit.gpgsign", "false"],
      ["core.autocrlf", "false"],
    ])
      fixtureGit(p, "config", k, v);
    writeFileSync(path.join(p, file), "distinct checkout " + i + "\n");
    fixtureGit(p, "add", "--", file);
    fixtureGit(p, "commit", "-m", "Native distinct checkout " + i);
    fixtureGit(
      p,
      "remote",
      "add",
      "origin",
      i < 2
        ? "https://forge-a.example.invalid/team/CommonRepo.git"
        : "https://forge-b.example.invalid:8443/team/CommonRepo.git",
    );
  }
  const linked = path.join(parent, "LinkedAlpha");
  fixtureGit(
    repos[0],
    "worktree",
    "add",
    "-b",
    "FixtureIdentityLinked",
    linked,
    "main",
  );
  const baseline = () => [
    fixtureSnapshot(repo, "e2e-file.txt"),
    ...repos.map((p) => fixtureSnapshot(p, file)),
    fixtureSnapshot(linked, file),
  ];
  const before = baseline();
  assert.equal(
    new Set(repos.map((p) => fixtureGit(p, "rev-parse", "HEAD"))).size,
    3,
  );
  assert.equal(
    path.normalize(fixtureGit(
      linked,
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    )),
    path.join(repos[0], ".git"),
  );
  const guard = () => {
    for (const p of [parent, ...repos, linked]) exactPath(p);
    assert.deepEqual(baseline(), before);
  };
  guard();
  return { parent, repos, linked, guard };
}
export function exactDefaultSelection(rows, repoPaths, expected) {
  return (
    repoPaths.every(
      (p) => rows.find((x) => x.path === p)?.reviewDefaultFor === expected[p],
    ) &&
    rows.filter((x) => repoPaths.includes(x.path)).length === repoPaths.length
  );
}
// XPath role is a string literal (not a child node-set). Native #85 showed
// the exact visible menu label, but the unquoted role could never match it.
export const repositoryIdentityMenuSelector = (label) =>
  '//*[@role="menuitem" and normalize-space(.)=' + JSON.stringify(label) + "]";

// Only an actual persisted landing, unique for this exact owner path,
// qualifies as the remembered checkout precondition.
export function exactRememberedCheckout(records, main, linked) {
  if (!records || typeof records !== "object" || Array.isArray(records)) return false;
  const matches = Object.values(records).filter((record) => record?.mainPath === main);
  return matches.length === 1 && matches[0].path === linked &&
    Number.isSafeInteger(matches[0].at) && matches[0].at > 0;
}

export async function testNativeRepoIdentity({
  api,
  dom,
  until,
  repo,
  out,
  record,
}) {
  assertSupplementalIsolation();
  const f = seedRepoIdentity(
    path.join(process.env.GE_NATIVE_DIR, "home"),
    repo,
  );
  const [a, b, c] = f.repos;
  const css = createNativeClick({
    api,
    dom,
    until,
    guard: f.guard,
    label: "native repository identity",
  });
  const click = (s) => css("css selector", s);
  const text = (s) =>
    css("xpath", "//button[normalize-space(.)=" + JSON.stringify(s) + "]");
  const menu = (s) =>
    css(
      "xpath",
      repositoryIdentityMenuSelector(s),
    );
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
  const ids = () => settings().recentRepos.map((r) => r.path);
  const rows = () =>
    dom(
      "return [...document.querySelectorAll('#repo-list-listbox [data-repo-path]')].filter(n=>n.getClientRects().length>0).map(n=>n.getAttribute('data-repo-path'))",
    );
  const row = (p) => "[data-repo-path=" + JSON.stringify(p) + "]";
  const tab = (p) => JSON.stringify(["repository", p]);
  const active = () =>
    dom(
      "return [...document.querySelectorAll('[data-work-tab][aria-selected=true]')].map(n=>n.getAttribute('data-work-tab'))",
    );
  const openList = async () => {
    await click('[data-work-tab="repositories"]');
    await until(
      async () =>
        JSON.stringify(await active()) === JSON.stringify(["repositories"]),
      "actual Repositories selected",
    );
  };
  const menuFor = async (p) =>
    click(row(p) + ' button[aria-label="Actions for CommonRepo"]');
  const shot = async (name) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
    );
    writeFileSync(path.join(out, "native-identity-" + name + ".png"), png);
  };
  await openList();
  assert.equal(exactPaths(ids(), [repo]), true);
  const opening = text("Auto Scan");
  opening.catch(() => {});
  await until(() => {
    const r = spawnSync(
      "xdotool",
      [
        "search",
        "--onlyvisible",
        "--name",
        "^Choose a folder to scan for Git repositories$",
      ],
      { encoding: "utf8", timeout: 5000 },
    );
    return (
      r.status === 0 &&
      r.stdout.trim().split(/\s+/).filter(Boolean).length === 1
    );
  }, "actual unique native Auto Scan chooser");
  const choice = spawnSync(
    "/usr/bin/python3",
    ["scripts/e2e-native-auto-scan-picker.py"],
    {
      encoding: "utf8",
      timeout: 60000,
      env: { ...process.env, GE_NATIVE_SCAN_PICKER_MODE: "select" },
    },
  );
  writeFileSync(
    path.join(out, "native-identity-picker.log"),
    (choice.stdout ?? "") + (choice.stderr ?? ""),
  );
  assert.equal(choice.status, 0, choice.stderr);
  await opening;
  await until(
    () =>
      dom(
        "return [...document.querySelectorAll('[role=dialog]')].some(d=>d.innerText.includes('Available to add: 3'))",
      ),
    "actual scan finds three same-name main repositories, linked excluded",
  );
  await text("Add all (3)");
  await until(
    () => exactPaths(ids(), [repo, a, b, c]),
    "exact three registered same-name fixture paths",
  );
  await text("Done");
  await until(
    async () => exactPaths(await rows(), [repo, a, b, c]),
    "actual unique same-name repo cards",
  );
  await until(
    () =>
      f.repos.every(
        (p, i) =>
          settings().recentRepos.find((x) => x.path === p)?.reviewOrigin ===
          (i === 2 ? otherOrigin : sameOrigin),
      ),
    "actual origin metadata exact host port and namespace",
  );
  await menuFor(a);
  await menu("Use as default Review clone");
  await until(
    () =>
      exactDefaultSelection(settings().recentRepos, f.repos, {
        [a]: sameOrigin,
      }),
    "explicit Review clone for host A",
  );
  await menuFor(c);
  await menu("Use as default Review clone");
  await until(
    () =>
      exactDefaultSelection(settings().recentRepos, f.repos, {
        [a]: sameOrigin,
        [c]: otherOrigin,
      }),
    "independent explicit Review clone for host B and port",
  );
  await menuFor(b);
  await menu("Use as default Review clone");
  await until(
    () =>
      exactDefaultSelection(settings().recentRepos, f.repos, {
        [b]: sameOrigin,
        [c]: otherOrigin,
      }),
    "same-origin transfer only clears previous host A path",
  );
  f.guard();
  await shot("defaults");
  record(
    "GE-REP-006",
    "actual native default Review clone exact same-origin path transfer while another host and port keeps separate default",
    { a, b, c, sameOrigin, otherOrigin, providerAccountNotClaimed: true },
  );
  record(
    "GE-REP-007",
    "actual native same-name three independent checkout identities preserve exact canonical host namespace and port when selecting default Review clones",
    { a, b, c, localIdentity: true, providerMRNotClaimed: true },
  );
  await menuFor(b);
  await menu("Reset Review clone to automatic");
  await until(
    () =>
      exactDefaultSelection(settings().recentRepos, f.repos, {
        [c]: otherOrigin,
      }),
    "reset exact host A without changing B",
  );
  // Open actual linked checkout through its owner row menu, then native
  // filtered Enter must remember that checkout, Shift+Enter selects main.
  await menuFor(a);
  await click("[role=menuitem][title=" + JSON.stringify(f.linked) + "]");
  await until(
    async () =>
      JSON.stringify(await active()) === JSON.stringify([tab(f.linked)]),
    "actual exact linked checkout opened",
  );
  const filter = 'input[aria-label="Filter repositories"]';
  const key = async (...keys) => {
    f.guard();
    assert.equal(await dom("return document.hasFocus()"), true);
    const r = spawnSync("xdotool", ["key", "--clearmodifiers", ...keys], {
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(r.status, 0, r.stderr);
  };
  async function selectMainRow() {
    // Product intentionally opens MAIN when the current repo belongs to the
    // same Git identity (resolveReopenTarget). That was #94's observed main
    // tab, not a failed remembered-checkout implementation. First genuinely
    // land on the independent initial fixture tab, without forgetting A.
    await click('[data-work-tab=' + JSON.stringify(tab(repo)) + ']');
    await until(async () => JSON.stringify(await active()) === JSON.stringify([tab(repo)]),
      "actual independent fixture checkout active before remembered reopen");
    const memoryFile = path.join(profile, "last-checkout.json");
    await until(() => {
      if (!existsSync(memoryFile)) return false;
      const st = lstatSync(memoryFile);
      assert.ok(st.isFile() && !st.isSymbolicLink() && st.uid === process.getuid() && st.size < 1024 * 1024);
      assert.equal(realpathSync(memoryFile), memoryFile);
      try { return exactRememberedCheckout(JSON.parse(readFileSync(memoryFile, "utf8")), a, f.linked); }
      catch (error) { if (error instanceof SyntaxError) return false; throw error; }
    }, "actual persisted exact linked landing for independent owner");
    await openList();
    const id = await click(filter);
    await api("POST", "/element/" + id + "/value", { text: a, value: [...a] });
    await until(
      async () =>
        exactPaths(await rows(), [a]) &&
        (await dom(
          "const n=document.querySelector(" +
            JSON.stringify(filter) +
            "),id=n.getAttribute('aria-activedescendant');return document.activeElement===n&&!!id&&document.getElementById(id)?.closest('[data-repo-path]')?.getAttribute('data-repo-path')===" +
            JSON.stringify(a),
        )),
      "exact filter focus for main owner row",
    );
    await until(() => dom("const nodes=[...document.querySelectorAll(arguments[0]+' [title]')].filter(n=>n.getClientRects().length>0);return nodes.some(n=>n.getAttribute('title')?.startsWith('Opens in worktree '+arguments[1]+'. ')&&n.getAttribute('title')?.endsWith('opens the main workspace.'))", [row(a),path.basename(f.linked)]),
      "actual visible owner row remembers exact linked checkout");
  }
  await selectMainRow();
  await shot("remembered-before-enter");
  await key("Return");
  await until(
    async () =>
      JSON.stringify(await active()) === JSON.stringify([tab(f.linked)]),
    "actual Enter opens remembered exact linked checkout",
  );
  await selectMainRow();
  await shot("remembered-before-shift-enter");
  await key("Shift+Return");
  await until(
    async () => JSON.stringify(await active()) === JSON.stringify([tab(a)]),
    "actual Shift+Enter selects exact owner main checkout",
  );
  f.guard();
  await shot("remembered-linked-main");
  record(
    "GE-REP-005",
    "actual native owner menu opens exact linked checkout, Enter remembers that linked path, Shift+Enter escapes to its exact main",
    { main: a, linked: f.linked, gitUnchanged: true },
  );
}
