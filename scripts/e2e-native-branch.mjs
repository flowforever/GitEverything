// Actual native branch switch protection using a branch created by the prior
// real Worktree journey and left in this isolated, remote-free fixture.
import assert from "node:assert/strict";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

export async function testNativeBranch({
  api,
  dom,
  until,
  git,
  repo,
  out,
  record,
}) {
  const root = path.join(process.env.GE_NATIVE_DIR, "home");
  const branch = "e2e-native-linked-clean";
  const file = path.join(repo, "e2e-file.txt");
  assert.equal(
    realpathSync(repo),
    realpathSync(path.join(root, "FixtureCheckout")),
  );
  assert.equal(
    realpathSync(file),
    path.join(realpathSync(repo), "e2e-file.txt"),
  );
  const head = git("rev-parse", "HEAD"),
    index = git("write-tree");
  const cleanBytes = readFileSync(file, "utf8");
  const dirtyBytes = cleanBytes + "\ne2e branch-switch tracked fixture\n";
  const guard = () => {
    assert.equal(git("remote"), "");
    assert.equal(
      git("worktree", "list", "--porcelain")
        .split(/\r?\n/)
        .filter((l) => l.startsWith("worktree ")).length,
      1,
    );
    assert.ok(["main", branch].includes(git("branch", "--show-current")));
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.equal(git("rev-parse", "refs/heads/" + branch), head);
    assert.equal(git("rev-parse", "refs/heads/main"), head);
    assert.equal(git("write-tree"), index);
    assert.equal(git("stash", "list", "--format=%H"), "");
    assert.ok(["", "M e2e-file.txt"].includes(git("status", "--porcelain")));
  };
  guard();
  assert.equal(git("branch", "--show-current"), "main");
  assert.equal(git("status", "--porcelain"), "");
  const expectState = (name, dirty) => {
    guard();
    assert.equal(git("branch", "--show-current"), name);
    assert.equal(git("status", "--porcelain"), dirty ? "M e2e-file.txt" : "");
    assert.equal(readFileSync(file, "utf8"), dirty ? dirtyBytes : cleanBytes);
  };
  const click = async (using, value) => {
    const id = await until(async () => {
      const e = await api("POST", "/element", { using, value });
      return e?.["element-6066-11e4-a52e-4f735466cecf"];
    }, "actual branch switch control " + value);
    guard();
    await api("POST", "/element/" + id + "/click", {});
  };
  const textButton = (name, scope = "") =>
    click(
      "xpath",
      scope +
        "//button[normalize-space(.)=" +
        JSON.stringify(name) +
        " and not(@disabled) and not(@aria-disabled='true')]",
    );
  const dialog = '[data-slot="dialog-content"][data-open]';
  const hasTitle = (title) =>
    dom(
      `return [...document.querySelectorAll(${JSON.stringify(dialog)})].some(d=>d.querySelector('[data-slot="dialog-title"]')?.textContent.trim()===${JSON.stringify(title)})`,
    );
  const title = "You have changes in progress";
  const choose = (label) =>
    textButton(
      label,
      "//*[@data-slot='dialog-content' and @data-open and .//*[normalize-space(.)=" +
        JSON.stringify(title) +
        "]]",
    );
  const openBranch = async (from) =>
    click(
      "xpath",
      "//button[@aria-expanded and normalize-space(.)=" +
        JSON.stringify(from) +
        "]",
    );
  const selectBranch = async (from, to) => {
    await openBranch(from);
    const selector = "button[data-row=" + JSON.stringify(to) + "]";
    await until(
      () =>
        dom(
          `return document.querySelectorAll(${JSON.stringify(selector)}).length===1`,
        ),
      "exact branch row " + to,
    );
    await click("css selector", selector);
  };
  const waitBranch = (name) =>
    until(
      () => git("branch", "--show-current") === name,
      "actual Git branch switch " + name,
      60000,
    );
  const waitDirtyRow = () =>
    until(
      () =>
        dom(
          "return Boolean(document.querySelector('[data-row=\"unstaged:e2e-file.txt\"]'))",
        ),
      "actual watched tracked row",
      45000,
    );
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
  // Prior real Worktree test removed linked checkout and retained exact branch.
  await textButton("Changes");
  await selectBranch("main", branch);
  await waitBranch(branch);
  expectState(branch, false);
  await selectBranch(branch, "main");
  await waitBranch("main");
  expectState("main", false);
  record(
    "GE-GIT-003",
    "actual clean switch to exact retained branch and back; same-head checkout preserved",
    { branch, head, index, returnedMain: true },
  );

  // Seed only the synthetic tracked file; dirty-state watcher is required.
  writeFileSync(file, dirtyBytes);
  expectState("main", true);
  await waitDirtyRow();
  await selectBranch("main", branch);
  await until(() => hasTitle(title), "dirty switch confirmation");
  assert.equal(
    await dom(
      `return [...document.querySelectorAll(${JSON.stringify(dialog)})].some(d => d.querySelector('[data-slot="dialog-description"]')?.textContent.includes(${JSON.stringify(branch)}))`,
    ),
    true,
  );
  await shot("native-branch-dirty-confirm.png");
  expectState("main", true);
  await choose("Cancel");
  await until(
    async () => !(await hasTitle(title)),
    "cancel closed branch confirmation",
  );
  expectState("main", true);
  record(
    "GE-GIT-003",
    "actual dirty branch switch cancel keeps exact tracked bytes, branch, HEAD and index; no stash",
    { branch, head, index, cancelPreserved: true },
  );

  // Explicit Bring changes is supported for this *same-head* branch pair.
  await selectBranch("main", branch);
  await until(() => hasTitle(title), "dirty bring confirmation");
  expectState("main", true);
  await choose("Bring changes");
  await waitBranch(branch);
  expectState(branch, true);
  await waitDirtyRow();
  await selectBranch(branch, "main");
  await until(() => hasTitle(title), "dirty return confirmation");
  await choose("Bring changes");
  await waitBranch("main");
  expectState("main", true);
  record(
    "GE-GIT-003",
    "actual explicit Bring changes switches same-head branch and back without dropping/stashing tracked bytes",
    {
      branch,
      head,
      index,
      returnedMain: true,
      exactDirtyBytes: true,
      noStash: true,
    },
  );
  // Return to exact prior fixture for subsequent sync tests via real UI.
  await openBranch("main");
  await textButton("Discard all changes…");
  const discard = "Discard all changes?";
  await until(
    () => hasTitle(discard),
    "discard synthetic tracked branch test edit",
  );
  expectState("main", true);
  await textButton(
    "Discard all",
    "//*[@data-slot='dialog-content' and @data-open and .//*[normalize-space(.)='Discard all changes?']]",
  );
  await until(
    () => git("status", "--porcelain") === "",
    "actual branch fixture clean",
    60000,
  );
  expectState("main", false);
}
