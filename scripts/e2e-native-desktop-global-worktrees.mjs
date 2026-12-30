// Desktop-only native global Worktrees manager. Both independent roots are
// synthetic local repositories. CLI seeds linked paths, never removes them.
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { createNativeClick } from "./e2e-native-click.mjs";
import { prepareMacSortPassive } from "./e2e-native-macos-sort-passive.mjs";
import {selectMacOldestByKeyboard} from "./e2e-native-macos-sort-keyboard.mjs";
import { prepareDesktopFixedInput } from "./e2e-native-desktop-fixed-input.mjs";
import { prepareMacJxaSort } from "./e2e-native-macos-jxa-sort.mjs";
import {
  SECOND_BYTES,
  secondRepo,
  seedDesktopSecondRepo,
} from "./e2e-native-desktop-cross-worktree-fixtures.mjs";
import {
  assertHostedDesktopGit,
  primaryGitFixture,
} from "./e2e-native-desktop-git-fixtures.mjs";
import { matchesNativeGlobalRows } from "./e2e-native-global-worktrees.mjs";
import {
  clearNativeWorktreeSearch,
  macWorktreeSelectedBackspace,
} from "./e2e-native-worktree-search.mjs";
export const DESKTOP_GLOBAL_SCENARIO = "desktop-global-worktrees";
const branch = "e2e-global-same-branch";
const dirtyFile = "global-fixture-dirty.txt";
const dirtyBytes = "Synthetic global dirty linked removal evidence\n";
const norm = (p) =>
  process.platform === "win32" ? p.replace(/\\/g, "/").toLowerCase() : p;
function exactNode(p, dir = true) {
  const st = lstatSync(p);
  assert.ok(dir ? st.isDirectory() : st.isFile());
  assert.ok(!st.isSymbolicLink());
  assert.equal(norm(realpathSync(p)), norm(path.resolve(p)));
}
// Product Last updated is the actual worktree index mtime, not HEAD commit
// time. Read independent filesystem nanoseconds and truncate to epoch ms as
// the native backend does. Both fixture index files must actually exist.
export function fixtureActivityMs(gitDir) {
  const indexPath = path.join(gitDir, "index");
  exactNode(indexPath, false);
  return Number(lstatSync(indexPath, { bigint: true }).mtimeNs / 1000000n);
}
function absent(p) {
  try {
    lstatSync(p);
  } catch (e) {
    if (e.code === "ENOENT") return;
    throw e;
  }
  throw Error("Refusing existing fixture path " + p);
}
function gitAt(dir, args, env = process.env) {
  const r = spawnSync("git", ["--no-optional-locks", "-C", dir, ...args], {
    encoding: "utf8",
    timeout: 20000,
    env,
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trimEnd();
}
function scopeGuard() {
  assert.equal(process.env.GIT_ALLOW_PROTOCOL, "file");
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  ])
    assert.ok(!process.env[key], "Unexpected Git scope override " + key);
}
const git = (repo, ...args) => gitAt(repo, args);
const gitSnapshot = (repo, proof) => ({
  head: git(repo, "rev-parse", "HEAD"),
  branch: git(repo, "branch", "--show-current"),
  headTree: git(repo, "rev-parse", "HEAD^{tree}"),
  entries: git(repo, "ls-files", "--stage"),
  statuses: git(repo, "status", "--porcelain"),
  refs: git(repo, "for-each-ref", "--format=%(refname) %(objectname)"),
  config: git(repo, "config", "--local", "--list"),
  worktrees: git(repo, "worktree", "list", "--porcelain"),
  file: readFileSync(path.join(repo, proof)).toString("base64"),
});
export function seedDesktopGlobalWorktrees({ root, repo }) {
  scopeGuard();
  root = realpathSync(root);
  repo = path.resolve(repo);
  const second = secondRepo(root);
  const cases = [
    {
      repo,
      linked: path.join(root, "FixtureGlobalDesktopOriginal"),
      proof: "e2e-file.txt",
      date: "2020-01-01T12:00:00Z",
      activityDate: "2023-01-01T12:00:00Z",
    },
    {
      repo: second,
      linked: path.join(root, "FixtureGlobalDesktopSecondary"),
      proof: "e2e-file.txt",
      date: "2021-01-01T12:00:00Z",
      activityDate: "2022-01-01T12:00:00Z",
    },
  ];
  // Establish exact clean primary and file-only, auth-free scope before any
  // fixture Git writes. Its one-worktree restriction holds before seeding.
  primaryGitFixture({ root, repo }).guard();
  const structure = () => {
    scopeGuard();
    assert.equal(process.env.GIT_CONFIG_NOSYSTEM, "1");
    assert.equal(
      norm(process.env.GIT_CONFIG_GLOBAL),
      norm(
        process.platform === "win32"
          ? path.join(root, "gitconfig")
          : "/dev/null",
      ),
    );
    if (process.platform === "win32") {
      exactNode(path.join(root, "gitconfig"), false);
      assert.equal(readFileSync(path.join(root, "gitconfig")).length, 0);
    }
    for (const key of [
      "GH_TOKEN",
      "GITHUB_TOKEN",
      "GH_ENTERPRISE_TOKEN",
      "GITHUB_ENTERPRISE_TOKEN",
      "GITLAB_TOKEN",
      "GLAB_TOKEN",
      "GIT_CONFIG_COUNT",
      "GIT_CONFIG_PARAMETERS",
      "GIT_CONFIG_SYSTEM",
    ])
      assert.equal(
        process.env[key],
        undefined,
        "Unexpected auth or Git override " + key,
      );
    exactNode(root);
    exactNode(path.join(root, "home"));
    exactNode(path.join(root, "desktop-worktrees"));
    exactNode(path.join(root, "desktop-worktrees", "home"));
    for (const c of cases) {
      exactNode(c.repo);
      exactNode(path.join(c.repo, ".git"));
      exactNode(path.join(c.repo, c.proof), false);
      assert.equal(
        norm(realpathSync(git(c.repo, "rev-parse", "--absolute-git-dir"))),
        norm(path.join(c.repo, ".git")),
      );
      assert.equal(
        norm(realpathSync(git(c.repo, "rev-parse", "--show-toplevel"))),
        norm(c.repo),
      );
      assert.equal(git(c.repo, "branch", "--show-current"), "main");
      assert.equal(git(c.repo, "remote"), "");
      assert.deepEqual(git(c.repo, "ls-files").split(/\r?\n/), [c.proof]);
      assert.equal(git(c.repo, "stash", "list", "--format=%H"), "");
      assert.equal(
        git(c.repo, "ls-files", "--others", "--exclude-standard"),
        "",
      );
      assert.ok(
        !git(c.repo, "config", "--local", "--list").includes("core.hookspath="),
      );
    }
    assert.equal(
      readFileSync(path.join(second, "e2e-file.txt"), "utf8"),
      SECOND_BYTES,
    );
  };
  structure();
  for (const c of cases) {
    absent(c.linked);
    c.before = gitSnapshot(c.repo, c.proof);
    assert.equal(c.before.statuses, "");
    assert.equal(git(c.repo, "stash", "list", "--format=%H"), "");
    assert.equal(
      c.before.worktrees.split(/\r?\n/).filter((l) => l.startsWith("worktree "))
        .length,
      1,
    );
    assert.equal(git(c.repo, "branch", "--list", branch), "");
    assert.equal(git(c.repo, "ls-files", "-u"), "");
  }
  assert.notEqual(cases[0].before.head, cases[1].before.head);
  const removed = new Set();
  const dirty = new Set();
  const validatePrimary = (c) => {
    const now = gitSnapshot(c.repo, c.proof);
    for (const key of [
      "head",
      "branch",
      "headTree",
      "entries",
      "statuses",
      "config",
      "file",
    ])
      assert.equal(now[key], c.before[key], key + " of primary changed");
    const expectedRefs = [
      ...c.before.refs.split("\n").filter(Boolean),
      "refs/heads/" + branch + " " + c.head,
    ].sort();
    assert.deepEqual(now.refs.split("\n").filter(Boolean).sort(), expectedRefs);
    assert.deepEqual(
      now.worktrees
        .split(/\r?\n/)
        .filter((l) => l.startsWith("worktree "))
        .map((l) => norm(l.slice(9)))
        .sort(),
      (removed.has(c) ? [norm(c.repo)] : [norm(c.repo), norm(c.linked)]).sort(),
    );
  };
  for (const c of cases) {
    structure();
    absent(c.linked);
    // commit-tree writes only a new object; distinct deterministic commit
    // timestamps make sort evidence independent of fixture creation speed.
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: "Synthetic fixture",
      GIT_AUTHOR_EMAIL: "fixture@example.invalid",
      GIT_COMMITTER_NAME: "Synthetic fixture",
      GIT_COMMITTER_EMAIL: "fixture@example.invalid",
      GIT_AUTHOR_DATE: c.date,
      GIT_COMMITTER_DATE: c.date,
    };
    c.head = gitAt(
      c.repo,
      [
        "-c",
        "commit.gpgsign=false",
        "commit-tree",
        git(c.repo, "rev-parse", "HEAD^{tree}"),
        "-p",
        c.before.head,
        "-m",
        "synthetic global linked ordering",
      ],
      env,
    );
    git(c.repo, "worktree", "add", "-b", branch, c.linked, c.head);
    c.time = Number(git(c.linked, "show", "-s", "--format=%ct", "HEAD"));
    assert.equal(c.time, Date.parse(c.date) / 1000);
    validatePrimary(c);
    c.linkedBefore = gitSnapshot(c.linked, c.proof);
    c.gitDir = realpathSync(git(c.linked, "rev-parse", "--absolute-git-dir"));
    assert.equal(
      norm(path.dirname(c.gitDir)),
      norm(path.join(c.repo, ".git", "worktrees")),
    );
    // Deliberately reverse activity vs HEAD ordering on these synthetic
    // fixtures. This proves both UI sorts use committer time, not the Last
    // updated timestamp. No tracked bytes, index entries or refs change.
    const indexPath = path.join(c.gitDir, "index");
    exactNode(indexPath, false);
    const beforeIndex = readFileSync(indexPath);
    const activity = new Date(c.activityDate);
    utimesSync(indexPath, activity, activity);
    c.activityMs = fixtureActivityMs(c.gitDir);
    assert.equal(c.activityMs, activity.getTime());
    assert.deepEqual(readFileSync(indexPath), beforeIndex);
  }
  assert.ok(
    cases[0].time < cases[1].time && cases[0].activityMs > cases[1].activityMs,
  );
  const guard = () => {
    structure();
    for (const c of cases) {
      validatePrimary(c);
      if (removed.has(c)) {
        absent(c.linked);
        absent(c.gitDir);
        continue;
      }
      exactNode(c.linked);
      exactNode(path.join(c.linked, ".git"), false);
      exactNode(path.join(c.linked, c.proof), false);
      assert.equal(
        norm(realpathSync(git(c.linked, "rev-parse", "--show-toplevel"))),
        norm(c.linked),
      );
      const common = git(
        c.linked,
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
      );
      assert.equal(norm(realpathSync(common)), norm(path.join(c.repo, ".git")));
      const gitDir = realpathSync(
        git(c.linked, "rev-parse", "--absolute-git-dir"),
      );
      assert.equal(
        norm(path.dirname(gitDir)),
        norm(path.join(c.repo, ".git", "worktrees")),
      );
      assert.equal(git(c.linked, "branch", "--show-current"), branch);
      assert.equal(git(c.linked, "rev-parse", "HEAD"), c.head);
      assert.equal(norm(gitDir), norm(c.gitDir));
      const expectedStatus = dirty.has(c) ? "?? " + dirtyFile : "";
      assert.equal(git(c.linked, "status", "--porcelain"), expectedStatus);
      assert.deepEqual(gitSnapshot(c.linked, c.proof), {
        ...c.linkedBefore,
        statuses: expectedStatus,
      });
      if (dirty.has(c)) {
        const synthetic = path.join(c.linked, dirtyFile);
        exactNode(synthetic, false);
        assert.equal(readFileSync(synthetic, "utf8"), dirtyBytes);
      } else absent(path.join(c.linked, dirtyFile));
    }
    assert.notEqual(cases[0].head, cases[1].head);
    assert.notEqual(cases[0].gitDir, cases[1].gitDir);
  };
  const seedDirty = (c) => {
    assert.ok(cases.includes(c) && !removed.has(c) && !dirty.has(c));
    guard();
    const p = path.join(c.linked, dirtyFile);
    absent(p);
    writeFileSync(p, dirtyBytes, { flag: "wx" });
    dirty.add(c);
    guard();
  };
  const acceptRemoved = (c) => {
    assert.ok(cases.includes(c) && !removed.has(c));
    // Only observation of the exact completed GUI removal may transition the
    // strict guard. No Git delete command and no relaxation for its sibling.
    absent(c.linked);
    absent(c.gitDir);
    removed.add(c);
    guard();
  };
  guard();
  return { cases, second, root, guard, seedDirty, acceptRemoved };
}

// Native WebDriver element/value reported success on both desktop platforms
// but actually left the select at newest. Read target identity only; use
// fixed OS keys and require actual selected value plus the existing rows.
export function assertNativeOldestSortTarget(s) {
  assert.equal(s.visibleCount,1,"exact one visible sort select");
  assert.equal(s.focused,true,"exact sort select is not focused");
  assert.equal(s.enabled,true,"sort select disabled");
  assert.equal(s.value,"newest","unexpected initial sort value");
  assert.deepEqual(s.options,[["newest","Newest HEAD first"],["oldest","Oldest HEAD first"]]);
}

export async function testNativeDesktopGlobalWorktrees({
  api,
  dom,
  until,
  repo,
  out,
  record,
}) {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(
    process.env.GE_NATIVE_DESKTOP_GIT_SCENARIO,
    DESKTOP_GLOBAL_SCENARIO,
  );
  assert.ok(["Windows", "macOS"].includes(process.env.RUNNER_OS));
  const host = assertHostedDesktopGit({ repo, out });
  const f = seedDesktopGlobalWorktrees({ root: host.root, repo: host.repo });
  const [older, newer] = f.cases;
  const tab = (id) => "[data-work-tab=" + JSON.stringify(id) + "]";
  const repoTab = (p) => tab(JSON.stringify(["repository", norm(p)]));
  const active = (selector) =>
    dom(
      `return document.querySelector(${JSON.stringify(selector)})?.getAttribute("aria-selected")==="true"`,
    );
  const all = tab("all-worktrees");
  const click = createNativeClick({
    api,
    dom,
    until,
    guard: f.guard,
    label: "global worktrees",
  });
  const shot = async (name) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    );
    writeFileSync(path.join(out, name), png);
  };
  const search = '[aria-label="Search repo, branch or path"]';
  const sort = 'select[aria-label="Sort worktrees"]';
  const globalSnapshot = () =>
    dom(`const visible=n=>!!n&&n.getClientRects().length>0&&getComputedStyle(n).visibility==="visible"&&!n.closest("[hidden]");
    const pages=[...document.querySelectorAll('section[aria-label="All worktrees"]')].filter(visible);
    if(pages.length!==1)return {visiblePages:pages.length};
    const page=pages[0],fields=[...document.querySelectorAll(${JSON.stringify(search)})].filter(visible);
    if(fields.length!==1)return {visiblePages:1,visibleFields:fields.length};
    const field=fields[0],rows=[...page.querySelectorAll('button[data-wt-page-path]')].filter(visible);
    return {visiblePages:1,visibleFields:1,firstMatch:document.querySelector(${JSON.stringify(search)})===field,
      value:field.value,focused:document.hasFocus()&&document.activeElement===field,selectionStart:field.selectionStart,selectionEnd:field.selectionEnd,
      paths:rows.map(n=>n.getAttribute("data-wt-page-path")),labels:rows.map(n=>n.closest("li").innerText),
      heads:rows.map(n=>[...n.closest("li").querySelectorAll('span[title]')].map(x=>x.title)),
      dates:rows.map(n=>n.closest("li").querySelector("time")?.dateTime),
      sort:document.querySelector(${JSON.stringify(sort)})?.value,
      emptyMessage:page.innerText.includes("No matching worktrees."),text:page.innerText};`);
  const expectRows = async (expected, query, sortValue) => {
    let state;
    const observations = [];
    await until(async () => {
      state = await globalSnapshot();
      // Exact independent activity mtime for the rows that still exist.
      const expectedActivity = expected.map((c) => fixtureActivityMs(c.gitDir));
      const sample = {
        state,
        expected: expected.map((c, i) => ({
          path: c.linked,
          head: c.head,
          headCommitMs: c.time * 1000,
          activityMs: expectedActivity[i],
        })),
        query,
        sortValue,
      };
      if (
        !observations.length ||
        JSON.stringify(observations.at(-1)) !== JSON.stringify(sample)
      ) {
        observations.push(sample);
        writeFileSync(
          path.join(
            out,
            "native-desktop-global-worktrees-latest-observations.json",
          ),
          JSON.stringify(observations, null, 2) + "\n",
        );
      }
      return matchesNativeGlobalRows(
        state,
        expected,
        query,
        sortValue,
        expectedActivity,
      );
    }, "exact global linked rows, owner, branch, HEAD, order and count");
    return state;
  };
  const wd = (id, text) =>
    api("POST", "/element/" + id + "/value", { text, value: [...text] });
  const winBackspace = () => {
    const r = spawnSync(
      "pwsh",
      [
        "-NoProfile",
        "-NonInteractive",
        "-STA",
        "-File",
        "scripts/e2e-native-backspace-windows.ps1",
      ],
      { encoding: "utf8", timeout: 15000, windowsHide: true },
    );
    assert.equal(r.status, 0, r.stderr || String(r.error));
    console.log(r.stdout?.trim());
  };
  const type = async (value) => {
    assert.equal(await active(all), true);
    const state = await globalSnapshot();
    assert.equal(state.value, "");
    assert.equal(state.firstMatch, true);
    const id = await click("css selector", search);
    const focus = await globalSnapshot();
    assert.equal(focus.focused, true);
    f.guard();
    await wd(id, value);
  };
  const clear = async (query, paths) => {
    const before = await globalSnapshot();
    assert.equal(before.value, query);
    await clearNativeWorktreeSearch({
      snapshot: globalSnapshot,
      click: () => click("css selector", search),
      guard: f.guard,
      isActive: () => active(all),
      expectedValue: query,
      currentPaths: before.paths,
      expectedPaths: paths,
      selectAll: (id) =>
        wd(
          id,
          (process.platform === "darwin" ? "\uE03D" : "\uE009") + "a\uE000",
        ),
      backspace: (id) =>
        process.platform === "darwin"
          ? macWorktreeSelectedBackspace(api, id)
          : winBackspace(),
      until,
    });
  };
  assert.equal(await active(repoTab(repo)), true);
  await click("css selector", tab("repositories"));
  await until(() => active(tab("repositories")), "actual Repositories active");
  if (process.platform === "win32") {
    const pickerOut = path.join(out, "desktop-global-second-picker");
    mkdirSync(pickerOut);
    const opening = click(
      "xpath",
      '//button[normalize-space(.)="Open repository"]',
    );
    opening.catch(() => {});
    const r = await promisify(execFile)(
      "powershell.exe",
      [
        "-NoProfile",
        "-STA",
        "-NonInteractive",
        "-File",
        "scripts/e2e-native-picker-windows.ps1",
      ],
      {
        encoding: "utf8",
        timeout: 60000,
        env: {
          ...process.env,
          GE_NATIVE_DIR: path.join(f.root, "desktop-worktrees"),
          GE_NATIVE_REPO: f.second,
          GE_E2E_OUTPUT_DIR: pickerOut,
        },
      },
    ).then(
      ({ stdout, stderr }) => ({ status: 0, stdout, stderr }),
      (e) => ({
        status: e.code,
        stdout: e.stdout,
        stderr: e.stderr ?? e.message,
      }),
    );
    const log = (r.stdout ?? "") + (r.stderr ?? "");
    writeFileSync(path.join(pickerOut, "native-picker.log"), log);
    assert.equal(r.status, 0, log);
    await opening;
  } else {
    const exact = await until(async () => {
      const paths = await dom(
        "return [...document.querySelectorAll('[data-repo-path]')].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.repoPath)",
      );
      const matches = paths.filter((p) => norm(p) === norm(f.second));
      return matches.length === 1 ? matches[0] : false;
    }, "actual exact seeded second Repositories row");
    await click(
      "css selector",
      "[data-repo-path=" + JSON.stringify(exact) + "] [role=option]",
    );
  }
  await until(() => active(repoTab(f.second)), "actual exact second Repo tab");
  f.guard();
  await shot("native-desktop-global-secondary-registered.png");
  await click("css selector", tab("repositories"));
  await until(() => active(tab("repositories")), "actual Repositories active");
  await click("css selector", 'button[aria-label="Manage all worktrees"]');
  await until(() => active(all), "global All Worktrees tab active");
  await click("css selector", 'button[aria-label="Refresh worktrees"]');
  const initial = await expectRows([newer, older], "", "newest");
  assert.deepEqual(initial.dates.map(Date.parse), [
    newer.activityMs,
    older.activityMs,
  ]);
  await shot("native-desktop-global-worktrees-newest.png");
  f.guard();
  // Compile only the small test input helper BEFORE opening the actual select.
  // No product build, DOM assignment or synthetic events.
  const passiveMac=process.platform==="darwin" && process.env.GE_NATIVE_MAC_SORT_PASSIVE_ONLY==="1";
  const keyboardMac=process.platform==="darwin" && process.env.GE_NATIVE_MAC_SORT_KEYBOARD_ONLY==="1";
  assert.ok(!(passiveMac&&keyboardMac),"exclusive Mac sort modes");
  const jxaMac=process.env.GE_NATIVE_MAC_SORT_JXA==="1";
  assert.ok(!jxaMac||(keyboardMac&&!passiveMac),"JXA only exact native Mac closed-select keyboard route");
  const nativeSort=jxaMac?prepareMacJxaSort(f.root):passiveMac?prepareMacSortPassive(f.root):prepareDesktopFixedInput(f.root,"desktop-global-worktrees");
  if(keyboardMac){
    await selectMacOldestByKeyboard({click,dom,until,guard:f.guard,active:()=>active(all),input:nativeSort,
      diagnostic:proof=>writeFileSync(path.join(out,"native-desktop-global-sort-keyboard.json"),JSON.stringify(proof,null,2)+"\n")});
  } else {
  f.guard();
  await click("css selector", sort);
  const sortTarget=await dom(`const controls=[...document.querySelectorAll(${JSON.stringify(sort)})].filter(n=>n.getClientRects().length>0&&getComputedStyle(n).visibility==="visible"&&!n.closest("[hidden]"));
    const n=controls[0];return {visibleCount:controls.length,focused:document.hasFocus()&&document.activeElement===n,enabled:!!n&&!n.disabled,value:n?.value,options:n?[...n.options].map(o=>[o.value,o.textContent.trim()]):[]};`);
  assertNativeOldestSortTarget(sortTarget);
  f.guard();
  if(passiveMac){
    const proof=nativeSort();
    writeFileSync(path.join(out,"native-desktop-global-sort-passive.json"),JSON.stringify({sortTarget,proof},null,2)+"\n");
    f.guard();
    throw Error("Mac native sort diagnostic only: no key dispatch, no Case credit; inspect passive ownership proof");
  }
  const inputProof=nativeSort();
  assert.equal(inputProof.pid,Number(process.env.GE_NATIVE_PID));
  assert.equal(inputProof.operation,"fixed native oldest sort keys");
  writeFileSync(path.join(out,"native-desktop-global-sort-input.json"),JSON.stringify({sortTarget,inputProof},null,2)+"\n");
  }
  f.guard();
  const sorted = await expectRows([older, newer], "", "oldest");
  assert.deepEqual(sorted.dates.map(Date.parse), [
    older.activityMs,
    newer.activityMs,
  ]);
  await shot("native-desktop-global-worktrees-oldest.png");
  writeFileSync(
    path.join(out, "native-desktop-global-worktrees-orders.json"),
    JSON.stringify(
      {
        initial,
        sorted,
        fixture: f.cases.map((c) => ({
          repo: c.repo,
          linked: c.linked,
          head: c.head,
          time: c.time,
          activityMs: c.activityMs,
        })),
      },
      null,
      2,
    ) + "\n",
  );
  const allPaths = sorted.paths;
  await type(branch);
  await expectRows([older, newer], branch, "oldest");
  await clear(branch, allPaths);
  await expectRows([older, newer], "", "oldest");
  const noMatch = "no-matching-global-fixture-20261227";
  await type(noMatch);
  await expectRows([], noMatch, "oldest");
  await clear(noMatch, allPaths);
  await expectRows([older, newer], "", "oldest");
  for (const c of [newer, older]) {
    const query = path.basename(c.linked);
    await type(query);
    const one = await expectRows([c], query, "oldest");
    await shot("native-desktop-global-worktree-search-" + query + ".png");
    const p = one.paths[0];
    await click(
      "css selector",
      'section[aria-label="All worktrees"] button[data-wt-page-path=' +
        JSON.stringify(p) +
        "]",
    );
    await until(
      () => active(repoTab(c.linked)),
      "exact linked checkout active " + query,
    );
    f.guard();
    await shot("native-desktop-global-worktree-open-" + query + ".png");
    await click("css selector", all);
    await until(() => active(all), "return global worktree tab");
    await expectRows([c], query, "oldest");
    await clear(query, allPaths);
    await expectRows([older, newer], "", "oldest");
  }
  await click("css selector", repoTab(repo));
  await until(() => active(repoTab(repo)), "restore original primary tab");
  f.guard();
  record(
    "GE-WT-001",
    "actual desktop global Worktrees opens distinct exact seeded linked checkouts sharing branch name across independent repos",
    {
      sameBranch: branch,
      olderHead: older.head,
      newerHead: newer.head,
      distinctGitDir: true,
      distinctRepoIdentity: true,
      exactBothTabs: true,
      mainStatesUnchanged: true,
    },
  );
  record(
    "GE-WT-002",
    "actual desktop global All Worktrees lists only linked rows in both HEAD orders and exact repo-specific search/open",
    {
      linkedOnly: true,
      exactTwoRows: true,
      newestFirst: initial.paths.map(norm),
      oldestFirst: sorted.paths.map(norm),
      sameBranchAcrossBoth: true,
      exactSearchAndClear: true,
      noPhantomSearchMatch: true,
      exactBothOpen: true,
      mainStatesUnchanged: true,
    },
  );
  // Now exercise the manager's real Remove affordance, after the initial
  // read-only scope has already been completely verified.
  f.seedDirty(newer);
  await click("css selector", all);
  await until(() => active(all), "global manager active from primary");
  await expectRows([older, newer], "", "oldest");
  const dialog = '[data-slot="dialog-content"][data-open]';
  const removeSelector = (p) => {
    assert.equal(typeof p, "string");
    assert.ok(!p.includes("'"), "Unexpected quote in synthetic fixture path");
    return (
      "//section[@aria-label='All worktrees']//li[.//button[@data-wt-page-path='" +
      p +
      "']]//button[normalize-space(.)='Remove' and not(@disabled) and not(@aria-disabled='true')]"
    );
  };
  const confirm = (label) =>
    click(
      "xpath",
      '//*[@data-slot="dialog-content" and @data-open and .//*[@data-slot="dialog-title" and normalize-space(.)="Delete this worktree?"]]//button[normalize-space(.)=' +
        JSON.stringify(label) +
        ' and not(@disabled) and not(@aria-disabled="true")]',
    );
  const preview = async (c, isDirty) => {
    const wanted = isDirty ? "Force remove" : "Remove worktree";
    let observed;
    await until(async () => {
      observed =
        await dom(`const ds=[...document.querySelectorAll(${JSON.stringify(dialog)})].filter(n=>n.getClientRects().length>0);if(ds.length!==1)return {count:ds.length};
      const d=ds[0],target=d.querySelector("span.rounded.bg-muted.font-mono"),button=[...d.querySelectorAll("button")].find(n=>n.innerText.trim()===${JSON.stringify(wanted)});
      return {count:1,title:d.querySelector('[data-slot="dialog-title"]')?.innerText.trim(),target:target?.textContent,confirmEnabled:!!button&&!button.disabled&&button.getAttribute("aria-disabled")!=="true",files:[...d.querySelectorAll('[aria-label="Files with uncommitted changes"] li')].map(n=>n.innerText),text:d.innerText};`);
      return (
        observed.count === 1 &&
        observed.title === "Delete this worktree?" &&
        typeof observed.target === "string" &&
        norm(observed.target) === norm(c.linked) &&
        observed.confirmEnabled &&
        observed.text.includes(branch) &&
        !observed.text.includes("Checking for uncommitted changes") &&
        (isDirty
          ? observed.files.length === 1 &&
            observed.files[0].includes(dirtyFile) &&
            observed.files[0].includes("Untracked")
          : observed.files.length === 0)
      );
    }, "exact global removal preview " + path.basename(c.linked));
    f.guard();
    return observed;
  };
  const closePreview = async () => {
    await confirm("Cancel");
    await until(
      () => dom(`return !document.querySelector(${JSON.stringify(dialog)})`),
      "global removal Cancel closes preview",
    );
    f.guard();
  };
  let survivors = [older, newer];
  for (const c of [newer, older]) {
    const isDirty = c === newer;
    assert.equal(await active(all), true);
    const rows = await expectRows(survivors, "", "oldest");
    const p = rows.paths.find((p) => norm(p) === norm(c.linked));
    assert.ok(p);
    await click("xpath", removeSelector(p));
    const first = await preview(c, isDirty);
    await shot(
      "native-desktop-global-remove-" +
        (isDirty ? "dirty" : "clean") +
        "-cancel-preview.png",
    );
    await closePreview();
    await expectRows(survivors, "", "oldest");
    await click("xpath", removeSelector(p));
    const second = await preview(c, isDirty);
    assert.deepEqual(second.files, first.files);
    writeFileSync(
      path.join(
        out,
        "native-desktop-global-remove-" +
          (isDirty ? "dirty" : "clean") +
          "-preview.json",
      ),
      JSON.stringify(
        { first, second, path: c.linked, gitDir: c.gitDir, head: c.head },
        null,
        2,
      ) + "\n",
    );
    await shot(
      "native-desktop-global-remove-" +
        (isDirty ? "dirty" : "clean") +
        "-confirm-preview.png",
    );
    f.guard();
    await confirm(isDirty ? "Force remove" : "Remove worktree");
    // The old pre-action guard is deliberately strict while the app works.
    // Observe completion only; do not dispatch anything or delete via CLI.
    await until(
      () => !existsSync(c.linked) && !existsSync(c.gitDir),
      "exact selected linked checkout removed",
      60000,
    );
    f.acceptRemoved(c);
    survivors = survivors.filter((x) => x !== c);
    await until(
      () => dom(`return !document.querySelector(${JSON.stringify(dialog)})`),
      "global successful removal closes preview",
    );
    await expectRows(survivors, "", "oldest");
    await shot(
      "native-desktop-global-remove-" +
        (isDirty ? "dirty" : "clean") +
        "-complete.png",
    );
    record(
      "GE-WT-002",
      "actual desktop global manager " +
        (isDirty ? "dirty force" : "clean") +
        " Remove confirms exact linked path after Cancel; both primary states and branch refs preserved",
      {
        dirty: isDirty,
        cancelPreserved: true,
        exactPreview: true,
        linkedPathRemoved: true,
        exactGitDirRemoved: true,
        bothMainStatesUnchanged: true,
        bothBranchRefsPreserved: true,
        remainingPaths: survivors.map((r) => r.linked),
      },
    );
  }
  await click("css selector", repoTab(repo));
  await until(
    () => active(repoTab(repo)),
    "restore original primary after global removals",
  );
  f.guard();
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.ok(["win32", "darwin"].includes(process.platform));
  assert.equal(
    process.env.GE_NATIVE_DESKTOP_GIT_SCENARIO,
    DESKTOP_GLOBAL_SCENARIO,
  );
  assert.equal(
    process.env.RUNNER_OS,
    process.platform === "win32" ? "Windows" : "macOS",
  );
  const root = realpathSync(process.env.GE_NATIVE_DIR);
  assert.equal(
    norm(path.dirname(root)),
    norm(realpathSync(process.env.RUNNER_TEMP)),
  );
  assert.match(path.basename(root), /^ge-native-(?:e2e-|mac\.)/);
  assert.equal(
    norm(process.env.GE_NATIVE_REPO),
    norm(path.join(root, "home", "FixtureCheckout")),
  );
  console.log(
    "Seeded only independent local second repo " + seedDesktopSecondRepo(root),
  );
}
