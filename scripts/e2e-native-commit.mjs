// Real Commit controls + independent Git index/ref assertions; only the
// disposable synthetic checkout is writable. Never invoke Git commit via
// this helper or touch a remote.
import assert from "node:assert/strict";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export async function testNativeCommit({
  api,
  dom,
  until,
  git,
  baseline,
  repo,
  out,
  record,
}) {
  const expected = path.join(
    process.env.GE_NATIVE_DIR,
    "home",
    "FixtureCheckout",
  );
  assert.equal(realpathSync(repo), realpathSync(expected));
  assert.equal(git("remote"), "", "No remote may be present in commit fixture");
  assert.equal(git("rev-parse", "HEAD"), baseline.head);
  assert.equal(git("write-tree"), baseline.index);
  assert.equal(git("branch", "--show-current"), "main");
  assert.equal(git("status", "--porcelain"), "M e2e-file.txt");
  const file = path.join(repo, "e2e-file.txt");
  const form = 'section[aria-label="Commit form"]';
  const message = "E2E actual GUI commit";
  const element = async (using, value) =>
    until(async () => {
      const found = await api("POST", "/element", { using, value });
      return found?.["element-6066-11e4-a52e-4f735466cecf"];
    }, "exact Commit control " + value);
  const click = async (using, value) => {
    const id = await element(using, value);
    await api("POST", "/element/" + id + "/click", {});
  };
  const screenshot = async (name) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      "real native screenshot",
    );
    writeFileSync(path.join(out, name), png);
  };
  // Stage a second time via UI. Assert the actual staged tree is exactly what
  // the prior Stage was supposed to produce before opening the form.
  await until(
    () =>
      dom(
        "return Boolean(document.querySelector('[data-row=\"unstaged:e2e-file.txt\"]'))",
      ),
    "unstaged row after Unstage",
  );
  await click("css selector", '[data-row="unstaged:e2e-file.txt"]');
  await click("css selector", 'button[aria-label="Stage e2e-file.txt"]');
  await until(
    () => git("diff", "--cached", "--name-only") === "e2e-file.txt",
    "restaged exact file",
  );
  assert.equal(git("show", ":e2e-file.txt"), "base\nchanged");
  const stagedTree = git("write-tree");
  const toggle = form + ' button[aria-label="Commit"]';
  await until(
    () =>
      dom(
        "return document.querySelectorAll(" +
          JSON.stringify(toggle) +
          ").length===1",
      ),
    "single Commit disclosure",
  );
  if (
    await dom(
      "return document.querySelector(" +
        JSON.stringify(toggle) +
        ").getAttribute('aria-expanded') === 'false'",
    )
  )
    await click("css selector", toggle);
  const title = form + ' input[placeholder="Commit title"]';
  await until(
    () =>
      dom(
        "return document.querySelectorAll(" +
          JSON.stringify(title) +
          ").length===1",
      ),
    "commit title input",
  );
  const field = await element("css selector", title);
  assert.equal(
    await dom(
      "return document.querySelector(" + JSON.stringify(title) + ").value",
    ),
    "",
  );
  // Actual WebDriver key input, not direct setState or mutated store.
  await api("POST", "/element/" + field + "/click", {});
  await api("POST", "/element/" + field + "/value", {
    text: message,
    value: [...message],
  });
  await until(
    () =>
      dom(
        "return document.querySelector(" +
          JSON.stringify(title) +
          ").value===" +
          JSON.stringify(message),
      ),
    "typed Commit title",
  );
  const submit = "Commit (1) to main";
  const buttonProbe =
    "return Array.from(document.querySelectorAll(" +
    JSON.stringify(form + " button") +
    ")).filter(b=>b.textContent.trim()===" +
    JSON.stringify(submit) +
    "&&!b.disabled&&b.getAttribute('aria-disabled')!=='true').length===1";
  await until(() => dom(buttonProbe), "exact enabled Commit button");
  await screenshot("native-commit-draft.png");
  // Ensure the stage/branch hasn't changed while editing.
  assert.equal(git("write-tree"), stagedTree);
  assert.equal(git("rev-parse", "HEAD"), baseline.head);
  assert.equal(git("branch", "--show-current"), baseline.branch);
  await click(
    "xpath",
    '//section[@aria-label="Commit form"]//button[normalize-space(.)="' +
      submit +
      '"]',
  );
  await until(
    () => git("rev-parse", "HEAD") !== baseline.head,
    "actual Git commit landed",
  );
  const newHead = git("rev-parse", "HEAD");
  assert.match(newHead, /^[a-f0-9]{40}$/);
  assert.deepEqual(git("rev-list", "--parents", "-n1", newHead).split(" "), [
    newHead,
    baseline.head,
  ]);
  assert.equal(git("log", "-1", "--format=%s"), message);
  assert.equal(
    git("diff-tree", "--no-commit-id", "--name-only", "-r", newHead),
    "e2e-file.txt",
  );
  assert.equal(git("show", newHead + ":e2e-file.txt"), "base\nchanged");
  assert.equal(git("rev-parse", newHead + "^{tree}"), stagedTree);
  assert.equal(git("write-tree"), stagedTree);
  assert.equal(git("status", "--porcelain"), "");
  assert.equal(git("branch", "--show-current"), baseline.branch);
  assert.equal(readFileSync(file, "utf8"), baseline.file);
  const clean = () =>
    dom(
      "return document.body.innerText.includes('No local changes')&&!document.querySelector('[data-row=\"staged:e2e-file.txt\"]')&&!document.querySelector('[data-row=\"unstaged:e2e-file.txt\"]')",
    );
  await until(async () => {
    for (let sample = 0; sample < 3; sample++) {
      if (!(await clean())) return false;
      await delay(200);
    }
    return await clean();
  }, "settled clean Changes UI after commit");
  // Actual #347 Linux proof had a correct Git/DOM result but the immediate
  // screenshot still showed the compositor's prior committing frame. Require
  // sustained clean state before capture instead of counting a stale image.
  assert.equal(git("rev-parse", "HEAD"), newHead, "No duplicate commit");
  await screenshot("native-commit-complete.png");
  record(
    "GE-GIT-001",
    "real GUI Commit writes only exact staged tree, parent and message",
    {
      oldHead: baseline.head,
      newHead,
      stagedTree,
      branch: baseline.branch,
      workingFileUnchanged: true,
      cleanIndex: true,
      singleCommit: true,
      commitParentExact: true,
      commitTreeExact: true,
      commitMessageExact: true,
      committedFileExact: true,
      cleanWorkingTree: true,
      remoteFree: true,
    },
  );
}
