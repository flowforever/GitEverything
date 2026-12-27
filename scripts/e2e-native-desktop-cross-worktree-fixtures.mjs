// Independent remote-free second repository. The operation under test (Create
// Worktree/Open) is never implemented by the CLI; only seed and observe.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  assertHostedDesktopGit,
  normalizeFixturePath as norm,
} from "./e2e-native-desktop-git-fixtures.mjs";

export const DESKTOP_CROSS_SCENARIO = "desktop-worktree-cross-repo";
export const DESKTOP_CROSS_BRANCH = "e2e-desktop-cross-same-branch";
export const SECOND_BYTES = "Synthetic independent desktop repository proof\n";
export const SECOND_RELATIVE = path.join(
  "desktop-worktrees",
  "home",
  "FixtureCheckout",
);
export function secondRepo(root) {
  return path.join(root, SECOND_RELATIVE);
}
const gitAt = (repo, ...args) => {
  const r = spawnSync("git", ["--no-optional-locks", "-C", repo, ...args], {
    encoding: "utf8",
    timeout: 20000,
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trimEnd();
};
function exactNode(p, dir = true) {
  const s = lstatSync(p);
  assert.ok(!s.isSymbolicLink() && (dir ? s.isDirectory() : s.isFile()));
  assert.equal(norm(realpathSync(p)), norm(path.resolve(p)));
}
function absent(p) {
  try {
    lstatSync(p);
  } catch (e) {
    if (e.code === "ENOENT") return;
    throw e;
  }
  throw Error("Unexpected existing fixture target " + p);
}
function checkEnv(root) {
  assert.equal(process.env.GIT_ALLOW_PROTOCOL, "file");
  assert.equal(process.env.GIT_CONFIG_NOSYSTEM, "1");
  assert.equal(
    norm(process.env.GIT_CONFIG_GLOBAL),
    norm(
      process.platform === "win32" ? path.join(root, "gitconfig") : "/dev/null",
    ),
  );
  for (const k of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_CONFIG_COUNT",
    "GIT_CONFIG_PARAMETERS",
    "GIT_CONFIG_SYSTEM",
    "GH_TOKEN",
    "GITHUB_TOKEN",
    "GH_ENTERPRISE_TOKEN",
    "GITHUB_ENTERPRISE_TOKEN",
    "GITLAB_TOKEN",
    "GLAB_TOKEN",
  ])
    assert.equal(
      process.env[k],
      undefined,
      "Unexpected scope/auth override " + k,
    );
  if (process.platform === "win32") {
    exactNode(path.join(root, "gitconfig"), false);
    assert.equal(readFileSync(path.join(root, "gitconfig")).length, 0);
  }
}
export function seedDesktopSecondRepo(root) {
  exactNode(root);
  checkEnv(root);
  const original = path.join(root, "home", "FixtureCheckout");
  exactNode(original);
  exactNode(path.join(original, ".git"));
  exactNode(path.join(original, "e2e-file.txt"), false);
  assert.equal(
    norm(realpathSync(gitAt(original, "rev-parse", "--show-toplevel"))),
    norm(original),
  );
  assert.equal(gitAt(original, "remote"), "");
  const container = path.join(root, "desktop-worktrees");
  absent(container);
  mkdirSync(container);
  mkdirSync(path.join(container, "home"));
  const repo = secondRepo(root);
  mkdirSync(repo);
  const g = (...args) => gitAt(repo, ...args);
  g("init", "-b", "main");
  g("config", "user.name", "Synthetic independent fixture");
  g("config", "user.email", "fixture@example.invalid");
  g("config", "commit.gpgsign", "false");
  g("config", "core.autocrlf", "false");
  writeFileSync(path.join(repo, "e2e-file.txt"), SECOND_BYTES);
  g("add", "--", "e2e-file.txt");
  g("commit", "-m", "Synthetic independent desktop repository proof");
  assert.equal(g("status", "--porcelain"), "");
  assert.equal(g("remote"), "");
  assert.notEqual(g("rev-parse", "HEAD"), gitAt(original, "rev-parse", "HEAD"));
  return repo;
}
function identity(repo, linked = false) {
  exactNode(repo);
  exactNode(path.join(repo, ".git"), !linked);
  exactNode(path.join(repo, "e2e-file.txt"), false);
  const g = (...args) => gitAt(repo, ...args);
  assert.equal(
    norm(realpathSync(g("rev-parse", "--show-toplevel"))),
    norm(repo),
  );
  assert.equal(g("remote"), "");
  const gitDir = realpathSync(g("rev-parse", "--absolute-git-dir"));
  if (!linked) assert.equal(norm(gitDir), norm(path.join(repo, ".git")));
  assert.equal(g("ls-files"), "e2e-file.txt");
  const line = /^(100644|100755) blob ([0-9a-f]{40})\te2e-file\.txt$/.exec(
    g("ls-tree", "-r", "HEAD"),
  );
  assert.ok(line);
  const index = g("ls-files", "--stage");
  assert.equal(index, line[1] + " " + line[2] + " 0\te2e-file.txt");
  const bytes = readFileSync(path.join(repo, "e2e-file.txt"), "utf8");
  assert.equal(bytes.trimEnd(), g("show", "HEAD:e2e-file.txt"));
  assert.deepEqual(readdirSync(repo).sort(), [".git", "e2e-file.txt"].sort());
  return {
    head: g("rev-parse", "HEAD"),
    tree: g("rev-parse", "HEAD^{tree}"),
    branch: g("branch", "--show-current"),
    index,
    bytes,
    gitDir,
    status: g("status", "--porcelain"),
    refs: g("for-each-ref", "--format=%(refname) %(objectname)")
      .split(/\r?\n/)
      .sort(),
    paths: g("worktree", "list", "--porcelain")
      .split(/\r?\n/)
      .filter((l) => l.startsWith("worktree "))
      .map((l) => norm(l.slice(9)))
      .sort(),
  };
}
export function prepareDesktopCrossWorktree({ root, repo }) {
  checkEnv(root);
  exactNode(root);
  assert.equal(norm(repo), norm(path.join(root, "home", "FixtureCheckout")));
  const second = secondRepo(root);
  exactNode(path.dirname(path.dirname(second)));
  exactNode(path.dirname(second));
  const cases = [
    {
      owner: "original",
      repo,
      linked: path.join(root, "FixtureDesktopCrossOriginal"),
    },
    {
      owner: "secondary",
      repo: second,
      linked: path.join(root, "FixtureDesktopCrossSecondary"),
    },
  ];
  for (const c of cases) {
    absent(c.linked);
    c.baseline = identity(c.repo);
    assert.equal(c.baseline.branch, "main");
    assert.equal(c.baseline.status, "");
    assert.deepEqual(c.baseline.paths, [norm(c.repo)]);
    assert.ok(
      !c.baseline.refs.some(
        (r) =>
          r.startsWith("refs/stash ") ||
          r.startsWith("refs/heads/" + DESKTOP_CROSS_BRANCH + " "),
      ),
    );
  }
  assert.equal(cases[1].baseline.bytes, SECOND_BYTES);
  assert.notEqual(cases[0].baseline.head, cases[1].baseline.head);
  const created = new Set();
  function linkedProof(c) {
    const s = identity(c.linked, true);
    assert.equal(s.branch, DESKTOP_CROSS_BRANCH);
    assert.equal(s.head, c.baseline.head);
    assert.equal(s.tree, c.baseline.tree);
    assert.equal(s.index, c.baseline.index);
    assert.equal(s.bytes, c.baseline.bytes);
    assert.equal(s.status, "");
    assert.equal(
      norm(s.gitDir),
      norm(path.join(c.repo, ".git", "worktrees", path.basename(c.linked))),
    );
    return s;
  }
  function guard() {
    checkEnv(root);
    exactNode(root);
    exactNode(path.dirname(path.dirname(second)));
    exactNode(path.dirname(second));
    for (const c of cases) {
      const expected = {
        ...c.baseline,
        refs: [...c.baseline.refs],
        paths: [...c.baseline.paths],
      };
      if (created.has(c.owner)) {
        expected.refs.push(
          "refs/heads/" + DESKTOP_CROSS_BRANCH + " " + c.baseline.head,
        );
        expected.refs.sort();
        expected.paths.push(norm(c.linked));
        expected.paths.sort();
        linkedProof(c);
      } else absent(c.linked);
      assert.deepEqual(
        identity(c.repo),
        expected,
        "Exact primary unchanged, except intended new branch and linked path",
      );
    }
  }
  function acceptCreated(c) {
    assert.ok(cases.includes(c) && !created.has(c.owner));
    const p = linkedProof(c);
    created.add(c.owner);
    guard();
    return p;
  }
  guard();
  return { root, repo, second, cases, guard, acceptCreated };
}
export function hostedCrossWorktreeFixture({ repo, out }) {
  assert.equal(
    process.env.GE_NATIVE_DESKTOP_GIT_SCENARIO,
    DESKTOP_CROSS_SCENARIO,
  );
  const f = assertHostedDesktopGit({ repo, out });
  return prepareDesktopCrossWorktree({ root: f.root, repo: f.repo });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(
    process.env.RUNNER_OS,
    process.platform === "win32" ? "Windows" : "macOS",
  );
  assert.ok(["win32", "darwin"].includes(process.platform));
  assert.equal(
    process.env.GE_NATIVE_DESKTOP_GIT_SCENARIO,
    DESKTOP_CROSS_SCENARIO,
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
    "Seeded only remote-free second checkout " + seedDesktopSecondRepo(root),
  );
}
