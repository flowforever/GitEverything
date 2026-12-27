// Actual GUI creation of one identically named branch in each of two
// independent fixture repositories. Requires successful native Clone first.
// No CLI worktree/branch creation under test; CLI is verification only.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createNativeClick } from "./e2e-native-click.mjs";

const branch = "e2e-cross-repo-same-name";
const git = (dir, ...args) => {
  const r = spawnSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    timeout: 20000,
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trimEnd();
};
function dir(p) {
  const st = lstatSync(p);
  assert.ok(st.isDirectory() && !st.isSymbolicLink());
  assert.equal(realpathSync(p), path.resolve(p));
}
function file(p) {
  const st = lstatSync(p);
  assert.ok(st.isFile() && !st.isSymbolicLink());
  assert.equal(realpathSync(p), path.resolve(p));
}
function absent(p) {
  try {
    lstatSync(p);
  } catch (e) {
    if (e.code === "ENOENT") return;
    throw e;
  }
  throw Error("Unexpected existing path " + p);
}
const paths = (repo) =>
  git(repo, "worktree", "list", "--porcelain")
    .split(/\r?\n/)
    .filter((l) => l.startsWith("worktree "))
    .map((l) => l.slice(9))
    .sort();
const refs = (repo) =>
  git(repo, "for-each-ref", "--format=%(refname) %(objectname)")
    .split("\n")
    .filter(Boolean)
    .sort();
const primary = (repo, proof) => ({
  head: git(repo, "rev-parse", "HEAD"),
  headTree: git(repo, "rev-parse", "HEAD^{tree}"),
  branch: git(repo, "branch", "--show-current"),
  index: git(repo, "write-tree"),
  entries: git(repo, "ls-files", "--stage"),
  status: git(repo, "status", "--porcelain"),
  refs: refs(repo),
  config: git(repo, "config", "--local", "--list"),
  bytes: readFileSync(path.join(repo, proof)).toString("base64"),
  paths: paths(repo),
});
export function prepareCrossRepoCreate({ root, repo }) {
  root = realpathSync(root);
  repo = path.resolve(repo);
  const cloneParent = path.join(root, "FixtureCloneParent");
  const clone = path.join(cloneParent, "FixtureCloneSource");
  const bare = path.join(root, "FixtureCloneSource.git");
  const cases = [
    {
      repo,
      linked: path.join(root, "FixtureCrossRepoOriginal"),
      proof: "e2e-file.txt",
    },
    {
      repo: clone,
      linked: path.join(root, "FixtureCrossRepoClone"),
      proof: "native-clone-proof.txt",
    },
  ];
  const structure = () => {
    assert.equal(process.env.GIT_ALLOW_PROTOCOL, "file");
    for (const key of [
      "GIT_DIR",
      "GIT_WORK_TREE",
      "GIT_COMMON_DIR",
      "GIT_INDEX_FILE",
      "GIT_OBJECT_DIRECTORY",
      "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    ])
      assert.ok(!process.env[key], "Unexpected scope override " + key);
    assert.equal(repo, path.join(root, "FixtureCheckout"));
    dir(root);
    dir(cloneParent);
    dir(bare);
    for (const c of cases) {
      dir(c.repo);
      dir(path.join(c.repo, ".git"));
      file(path.join(c.repo, c.proof));
      assert.equal(
        realpathSync(git(c.repo, "rev-parse", "--show-toplevel")),
        c.repo,
      );
      assert.equal(
        realpathSync(git(c.repo, "rev-parse", "--absolute-git-dir")),
        path.join(c.repo, ".git"),
      );
      assert.equal(git(c.repo, "branch", "--show-current"), "main");
    }
    assert.equal(git(bare, "rev-parse", "--is-bare-repository"), "true");
    assert.equal(
      realpathSync(git(bare, "rev-parse", "--absolute-git-dir")),
      bare,
    );
    assert.equal(
      git(repo, "remote"),
      "",
      "Run this isolated scenario before native Sync; original fixture must remain remote-free",
    );
    const url = pathToFileURL(bare).href;
    assert.equal(git(clone, "remote"), "origin");
    assert.equal(git(clone, "remote", "get-url", "--all", "origin"), url);
    assert.equal(
      git(clone, "remote", "get-url", "--push", "--all", "origin"),
      url,
    );
  };
  structure();
  assert.equal(
    git(clone, "rev-parse", "HEAD"),
    git(bare, "rev-parse", "refs/heads/main"),
  );
  assert.equal(
    git(clone, "rev-parse", "refs/remotes/origin/main"),
    git(clone, "rev-parse", "HEAD"),
  );
  assert.equal(git(clone, "status", "--porcelain"), "");
  assert.equal(git(clone, "stash", "list", "--format=%H"), "");
  assert.equal(git(clone, "ls-files"), "native-clone-proof.txt");
  assert.equal(
    readFileSync(path.join(clone, "native-clone-proof.txt"), "utf8"),
    "Synthetic independent clone proof\n",
  );
  const remoteRefs = refs(bare);
  for (const c of cases) {
    absent(c.linked);
    c.before = primary(c.repo, c.proof);
    assert.deepEqual(c.before.paths, [c.repo]);
    assert.equal(git(c.repo, "branch", "--list", branch), "");
    assert.equal(git(c.repo, "ls-files", "-u"), "");
  }
  assert.notEqual(cases[0].before.head, cases[1].before.head);
  const created = new Map();
  const beforeOrAfter = (c, allowCreated) => {
    const current = primary(c.repo, c.proof);
    const expectedRefs = allowCreated
      ? [...c.before.refs, "refs/heads/" + branch + " " + c.before.head].sort()
      : c.before.refs;
    const expectedPaths = allowCreated
      ? [c.repo, c.linked].sort()
      : c.before.paths;
    assert.deepEqual(current, {
      ...c.before,
      refs: expectedRefs,
      paths: expectedPaths,
    });
    if (!allowCreated) {
      absent(c.linked);
      return;
    }
    dir(c.linked);
    file(path.join(c.linked, ".git"));
    file(path.join(c.linked, c.proof));
    assert.equal(
      realpathSync(git(c.linked, "rev-parse", "--show-toplevel")),
      c.linked,
    );
    assert.equal(
      realpathSync(
        git(
          c.linked,
          "rev-parse",
          "--path-format=absolute",
          "--git-common-dir",
        ),
      ),
      path.join(c.repo, ".git"),
    );
    const gitDir = realpathSync(
      git(c.linked, "rev-parse", "--absolute-git-dir"),
    );
    dir(gitDir);
    assert.equal(path.dirname(gitDir), path.join(c.repo, ".git", "worktrees"));
    assert.equal(git(c.linked, "branch", "--show-current"), branch);
    assert.equal(git(c.linked, "rev-parse", "HEAD"), c.before.head);
    assert.equal(
      git(c.repo, "rev-parse", "refs/heads/" + branch),
      c.before.head,
    );
    assert.equal(git(c.linked, "write-tree"), c.before.headTree);
    assert.equal(git(c.linked, "status", "--porcelain"), "");
    assert.equal(
      git(c.linked, "hash-object", c.proof),
      git(c.linked, "rev-parse", "HEAD:" + c.proof),
    );
    return {
      gitDir,
      head: c.before.head,
      tree: c.before.headTree,
      indexEntries: git(c.linked, "ls-files", "--stage"),
      bytes: readFileSync(path.join(c.linked, c.proof)).toString("base64"),
    };
  };
  const guard = () => {
    structure();
    assert.deepEqual(refs(bare), remoteRefs);
    for (const c of cases) {
      const linked = beforeOrAfter(c, created.has(c));
      if (created.has(c)) assert.deepEqual(linked, created.get(c));
    }
    if (created.size === 2)
      assert.notEqual(
        created.get(cases[0]).gitDir,
        created.get(cases[1]).gitDir,
      );
  };
  const acceptCreated = (c) => {
    assert.ok(cases.includes(c) && !created.has(c));
    structure();
    assert.deepEqual(refs(bare), remoteRefs);
    // Verify the other checkout is still exactly in its prior scope before
    // admitting observed completion of the sole app-initiated operation.
    for (const other of cases.filter((x) => x !== c)) {
      const proof = beforeOrAfter(other, created.has(other));
      if (created.has(other)) assert.deepEqual(proof, created.get(other));
    }
    const proof = beforeOrAfter(c, true);
    created.set(c, proof);
    guard();
    return proof;
  };
  guard();
  return { cases, clone, guard, acceptCreated };
}

export async function testNativeCrossRepoCreate({
  api,
  dom,
  until,
  repo,
  out,
  record,
}) {
  assert.equal(process.platform, "linux", "Linux supplemental scenario only");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.RUNNER_OS, "Linux");
  assert.equal(process.env.GE_NATIVE_NETWORK_ISOLATED, "1");
  const f = prepareCrossRepoCreate({
    root: path.join(process.env.GE_NATIVE_DIR, "home"),
    repo,
  });
  const tab = (id) => "[data-work-tab=" + JSON.stringify(id) + "]";
  const repoTab = (p) => tab(JSON.stringify(["repository", p]));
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
    label: "cross-repo create",
  });
  const exactClick = async (c, using, selector) => {
    assert.equal(await active(repoTab(c.repo)), true);
    return click(using, selector);
  };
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
  const key = (key) => {
    const r = spawnSync("xdotool", ["key", "--clearmodifiers", key], {
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(r.status, 0, r.stderr);
  };
  const field = (selector) =>
    dom(
      `const nodes=[...document.querySelectorAll(${JSON.stringify(selector)})].filter(n=>n.getClientRects().length>0);if(nodes.length!==1)return {count:nodes.length};const n=nodes[0];return{count:1,firstMatch:document.querySelector(${JSON.stringify(selector)})===n,value:n.value,focused:document.hasFocus()&&document.activeElement===n,start:n.selectionStart,end:n.selectionEnd};`,
    );
  const type = async (c, selector, value) => {
    const id = await exactClick(c, "css selector", selector);
    let prior = await field(selector);
    assert.ok(prior.count === 1 && prior.firstMatch && prior.focused);
    if (prior.value) {
      f.guard();
      key("ctrl+a");
      await until(async () => {
        const s = await field(selector);
        return (
          s.count === 1 &&
          s.firstMatch &&
          s.focused &&
          s.value === prior.value &&
          s.start === 0 &&
          s.end === prior.value.length
        );
      }, "exact selected " + selector);
      f.guard();
      const selected = await field(selector);
      assert.ok(
        selected.count === 1 &&
          selected.firstMatch &&
          selected.focused &&
          selected.value === prior.value &&
          selected.start === 0 &&
          selected.end === prior.value.length,
      );
      key("BackSpace");
      await until(async () => {
        const s = await field(selector);
        return s.count === 1 && s.firstMatch && s.focused && s.value === "";
      }, "committed empty " + selector);
    }
    f.guard();
    await api("POST", "/element/" + id + "/value", {
      text: value,
      value: [...value],
    });
    await until(async () => {
      const s = await field(selector);
      return s.count === 1 && s.firstMatch && s.focused && s.value === value;
    }, "exact typed " + selector);
  };
  const dialog = '[data-slot="dialog-content"][data-open]';
  const button = (text) =>
    '//*[@data-slot="dialog-content" and @data-open]//button[normalize-space(.)=' +
    JSON.stringify(text) +
    ' and not(@disabled) and not(@aria-disabled="true")]';
  const proofs = [];
  assert.equal(await active(repoTab(repo)), true);
  assert.ok(
    await dom(
      `return !!document.querySelector(${JSON.stringify(repoTab(f.clone))})`,
    ),
    "Actual prior Clone registered",
  );
  for (const c of f.cases) {
    if (!(await active(repoTab(c.repo))))
      await click("css selector", repoTab(c.repo));
    await until(() => active(repoTab(c.repo)), "exact primary repo selected");
    const visiblePage = () =>
      dom(
        "return [...document.querySelectorAll('[data-repo-tab=\"worktrees\"] .ge-worktrees-page')].some(n=>n.getClientRects().length>0)",
      );
    if (!(await visiblePage()))
      await exactClick(
        c,
        "xpath",
        '//button[normalize-space(.)="Worktrees" and not(ancestor::*[@hidden or contains(@style,"display: none")])]',
      );
    await until(visiblePage, "actual primary Worktrees page");
    const createButton =
      '//div[@data-repo-tab="worktrees" and not(ancestor::*[@hidden or contains(@style,"display: none")])]//button[normalize-space(.)="New worktree" and not(@disabled)]';
    await exactClick(c, "xpath", createButton);
    await until(async () => {
      const s = await field("#wt-new-branch");
      return s.count === 1 && s.firstMatch;
    }, "actual new branch dialog");
    await type(c, "#wt-new-branch", branch);
    await until(async () => {
      const s = await field("#wt-path");
      return s.count === 1 && s.value?.length > 0;
    }, "actual derived path");
    await type(c, "#wt-path", c.linked);
    const form = async () => {
      const s = await dom(
        `const d=document.querySelector(${JSON.stringify(dialog)});return {title:d?.querySelector('[data-slot="dialog-title"]')?.textContent.trim(),branch:document.querySelector("#wt-new-branch")?.value,base:document.querySelector("#wt-base")?.innerText.trim(),folder:document.querySelector("#wt-path")?.value,full:document.querySelector("#wt-path-full")?.textContent,button:[...d?.querySelectorAll("button")??[]].some(b=>b.innerText.trim()==="Create worktree"&&!b.disabled&&b.getAttribute("aria-disabled")!=="true")};`,
      );
      return (
        s.title === "New worktree" &&
        s.branch === branch &&
        s.base === "main" &&
        s.folder === c.linked &&
        s.full === c.linked &&
        s.button &&
        s
      );
    };
    const checked = await until(form, "explicit branch/base/folder/full path");
    f.guard();
    await shot(
      "native-cross-repo-create-" + path.basename(c.repo) + "-confirm.png",
    );
    await exactClick(c, "xpath", button("Create worktree"));
    await until(
      () => {
        try {
          return (
            lstatSync(path.join(c.linked, ".git")).isFile() &&
            paths(c.repo).includes(c.linked)
          );
        } catch {
          return false;
        }
      },
      "actual GUI linked checkout created",
      60000,
    );
    await until(
      () =>
        dom(
          `const d=document.querySelector(${JSON.stringify(dialog)});return !!d&&!!d.querySelector('button[data-slot="dialog-close"]')&&!d.querySelector("#wt-new-branch")`,
        ),
      "actual list dialog after Create",
    );
    const proof = f.acceptCreated(c);
    proofs.push({ repo: c.repo, path: c.linked, ...proof });
    await exactClick(
      c,
      "css selector",
      dialog + ' button[data-slot="dialog-close"]',
    );
    await until(
      () => dom(`return !document.querySelector(${JSON.stringify(dialog)})`),
      "actual Worktrees list dialog closed",
    );
    await until(
      () =>
        dom(
          `return [...document.querySelectorAll('button[data-wt-page-path]')].some(n=>n.getClientRects().length>0&&n.getAttribute("data-wt-page-path")===${JSON.stringify(c.linked)})`,
        ),
      "exact new linked row",
    );
    writeFileSync(
      path.join(
        out,
        "native-cross-repo-create-" + path.basename(c.repo) + ".json",
      ),
      JSON.stringify({ checked, proof }, null, 2) + "\n",
    );
    await shot(
      "native-cross-repo-create-" + path.basename(c.repo) + "-linked.png",
    );
    f.guard();
  }
  assert.notEqual(proofs[0].gitDir, proofs[1].gitDir);
  assert.notEqual(proofs[0].head, proofs[1].head);
  await click("css selector", tab("repositories"));
  await until(() => active(tab("repositories")), "actual Repositories");
  await click("css selector", 'button[aria-label="Manage all worktrees"]');
  await until(() => active(all), "actual global All Worktrees");
  await click("css selector", 'button[aria-label="Refresh worktrees"]');
  const rows = () =>
    dom(
      `const page=[...document.querySelectorAll('section[aria-label="All worktrees"]')].find(n=>n.getClientRects().length>0);return page&&[...page.querySelectorAll('button[data-wt-page-path]')].filter(n=>n.getClientRects().length>0).map(n=>({path:n.getAttribute("data-wt-page-path"),text:n.closest("li").innerText,titles:[...n.closest("li").querySelectorAll('[title]')].map(x=>x.title)}));`,
    );
  const exactRows = async () => {
    const r = await rows();
    if (!r || r.length !== 2) return false;
    return (
      proofs.every((p) =>
        r.some(
          (row) =>
            row.path === p.path &&
            row.text.includes(branch) &&
            row.text.includes(path.basename(p.repo)) &&
            row.titles.includes(p.head),
        ),
      ) && r
    );
  };
  const global = await until(
    exactRows,
    "global list contains only both exact cross-repo identities",
  );
  await shot("native-cross-repo-created-global.png");
  for (const c of f.cases) {
    assert.equal(await active(all), true);
    await until(exactRows, "exact two global rows before opening");
    await click(
      "css selector",
      "section[aria-label='All worktrees'] button[data-wt-page-path=" +
        JSON.stringify(c.linked) +
        "]",
    );
    await until(
      () => active(repoTab(c.linked)),
      "exact newly created linked checkout opens",
    );
    f.guard();
    await shot(
      "native-cross-repo-created-" + path.basename(c.repo) + "-open.png",
    );
    await click("css selector", all);
    await until(() => active(all), "restore global manager");
  }
  await click("css selector", repoTab(repo));
  await until(() => active(repoTab(repo)), "restore original primary");
  f.guard();
  writeFileSync(
    path.join(out, "native-cross-repo-created-global.json"),
    JSON.stringify({ proofs, global }, null, 2) + "\n",
  );
  record(
    "GE-WT-001",
    "actual GUI Create same-name branch in two independent repositories; exact HEAD/index, global list and both opened checkout identities",
    {
      sameBranch: branch,
      separateGitDirs: true,
      distinctRepoHeads: true,
      exactBothCreated: true,
      exactBothTabs: true,
      globalLinkedOnly: true,
      mainStatesUnchanged: true,
    },
  );
}
