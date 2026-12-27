// Native real GTK Auto Scan and actual production settings registration.
// All Git writes seed private repositories prior to user scanning only.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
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

export function seedAutoScan(root, repo) {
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
  const scan = path.join(root, "FixtureScanParent");
  assert.equal(existsSync(scan), false);
  mkdirSync(scan);
  const first = path.join(scan, "FixtureScanAlpha"),
    nested = path.join(first, "FixtureScanNested"),
    linked = path.join(scan, "FixtureScanLinked"),
    bare = path.join(scan, "FixtureScanBare.git"),
    non = path.join(scan, "FixtureNotRepo");
  const file = "native-scan.txt";
  for (const p of [first, nested]) {
    mkdirSync(p);
    fixtureGit(p, "init", "-b", "main");
    for (const [k, v] of [
      ["user.name", "Native Scan Fixture"],
      ["user.email", "scan@example.invalid"],
      ["commit.gpgsign", "false"],
      ["core.autocrlf", "false"],
    ])
      fixtureGit(p, "config", k, v);
    writeFileSync(path.join(p, file), path.basename(p) + "\n");
    fixtureGit(p, "add", "--", file);
    fixtureGit(p, "commit", "-m", "synthetic scan fixture");
  }
  mkdirSync(bare);
  fixtureGit(bare, "init", "--bare", "--initial-branch=main");
  mkdirSync(non);
  writeFileSync(path.join(non, "sentinel.txt"), "non Git protected");
  fixtureGit(
    first,
    "worktree",
    "add",
    "-b",
    "FixtureScanBranch",
    linked,
    "main",
  );
  assert.equal(
    path.normalize(fixtureGit(
      linked,
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    )),
    path.join(first, ".git"),
  );
  const read = () => [
    fixtureSnapshot(repo, "e2e-file.txt"),
    ...[first, nested, linked].map((p) => fixtureSnapshot(p, file)),
  ];
  const before = read();
  const bareRefs = fixtureGit(
    bare,
    "for-each-ref",
    "--format=%(refname) %(objectname)",
  );
  const guard = () => {
    for (const p of [scan, first, nested, linked, bare, non]) exactPath(p);
    assert.deepEqual(read(), before);
    assert.equal(
      fixtureGit(bare, "for-each-ref", "--format=%(refname) %(objectname)"),
      bareRefs,
    );
    assert.equal(
      readFileSync(path.join(non, "sentinel.txt"), "utf8"),
      "non Git protected",
    );
  };
  return { scan, first, nested, linked, bare, non, guard };
}

export async function testNativeAutoScan({
  api,
  dom,
  until,
  repo,
  out,
  record,
}) {
  assertSupplementalIsolation();
  const f = seedAutoScan(path.join(process.env.GE_NATIVE_DIR, "home"), repo);
  const click = createNativeClick({
    api,
    dom,
    until,
    guard: f.guard,
    label: "native Auto Scan",
  });
  const css = (s) => click("css selector", s);
  const text = (s) =>
    click("xpath", "//button[normalize-space(.)=" + JSON.stringify(s) + "]");
  const profile = safeProfile(
    realpathSync(process.env.GE_NATIVE_DIR),
    await api("POST", "/execute/async", {
      script:
        "const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",
      args: [],
    }),
  );
  const paths = () =>
    JSON.parse(
      readFileSync(path.join(profile, "settings.json"), "utf8"),
    ).settings.recentRepos.map((x) => x.path);
  const tabs = () =>
    dom(
      "return [...document.querySelectorAll('[data-work-tab][role=tab]')].map(n=>n.getAttribute('data-work-tab'))",
    );
  await css('[data-work-tab="repositories"]');
  await until(
    () =>
      dom(
        "return document.querySelector('[data-work-tab=repositories]')?.getAttribute('aria-selected')==='true'",
      ),
    "actual Repositories active",
  );
  const priorTabs = await tabs();
  assert.equal(exactPaths(paths(), [repo]), true);
  async function picker(mode) {
    const opening = text("Auto Scan");
    opening.catch(() => {});
    await until(() => {
      const r = spawnSync("xdotool", ["search", "--onlyvisible", "--name", "^Choose a folder to scan for Git repositories$"], {encoding:"utf8", timeout:5000});
      return r.status === 0 && r.stdout.trim().split(/\s+/).filter(Boolean).length === 1;
    }, "actual unique native Auto Scan chooser");
    const r = spawnSync(
      "/usr/bin/python3",
      ["scripts/e2e-native-auto-scan-picker.py"],
      {
        encoding: "utf8",
        timeout: 60000,
        env: { ...process.env, GE_NATIVE_SCAN_PICKER_MODE: mode },
      },
    );
    writeFileSync(
      path.join(out, "native-auto-scan-chooser-" + mode + ".log"),
      (r.stdout ?? "") + (r.stderr ?? ""),
    );
    assert.equal(r.status, 0, r.stderr);
    await opening;
  }
  await picker("cancel");
  f.guard();
  assert.equal(exactPaths(paths(), [repo]), true);
  assert.deepEqual(await tabs(), priorTabs);
  await picker("select");
  const dialog = '[data-slot="dialog-content"][data-open]';
  await until(
    () =>
      dom(
        "const d=document.querySelector(" +
          JSON.stringify(dialog) +
          ");return !!d&&d.innerText.includes('Auto Scan results')&&d.innerText.includes('Available to add: 2')",
      ),
    "actual two main repo scan results",
  );
  const checkbox = (name) =>
    dialog + " [role=checkbox][aria-label=" + JSON.stringify(name) + "]";
  const firstLabel = "FixtureScanAlpha · FixtureScanAlpha",
    nestedLabel = "FixtureScanNested · FixtureScanAlpha/FixtureScanNested";
  await until(
    () =>
      dom(
        "return !!document.querySelector(" +
          JSON.stringify(checkbox(firstLabel)) +
          ")&&!!document.querySelector(" +
          JSON.stringify(checkbox(nestedLabel)) +
          ")",
      ),
    "exact two discovered independent main paths",
  );
  assert.equal(exactPaths(paths(), [repo]), true);
  await css(checkbox(nestedLabel));
  await text("Add selected (1)");
  await until(
    () => exactPaths(paths(), [repo, f.nested]),
    "actual selected nested repository persisted only",
  );
  assert.deepEqual(await tabs(), priorTabs);
  f.guard();
  record(
    "GE-REP-002",
    "actual native Auto Scan GTK cancel then selects exact parent; nested main only added by explicit selected batch",
    {
      selected: f.nested,
      notAdded: f.first,
      linkedExcluded: true,
      bareExcluded: true,
      noNewTabs: true,
    },
  );
  await text("Add all (1)");
  await until(
    () => exactPaths(paths(), [repo, f.nested, f.first]),
    "actual Add all exact remaining main repo",
  );
  assert.deepEqual(await tabs(), priorTabs);
  f.guard();
  await text("Done");
  await picker("rescan");
  await until(
    () =>
      dom(
        "const d=document.querySelector(" +
          JSON.stringify(dialog) +
          ");return !!d&&d.innerText.includes('No new repositories to add.')",
      ),
    "actual duplicate rescan no new results",
  );
  assert.equal(exactPaths(paths(), [repo, f.first, f.nested]), true);
  assert.deepEqual(await tabs(), priorTabs);
  f.guard();
  const png = Buffer.from(await api("GET", "/screenshot"), "base64");
  assert.ok(png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a");
  writeFileSync(path.join(out, "native-auto-scan-no-duplicates.png"), png);
  record(
    "GE-REP-002",
    "actual native Auto Scan explicit remaining batch, duplicate rescan, linked/bare/nonGit excluded without clone or checkout/tab mutation",
    { paths: [f.first, f.nested], noDuplicates: true, noGitWrites: true },
  );
}
