// Create/open/cancel removal/force-remove only a disposable linked checkout,
// through REAL native app controls. Git CLI below is strictly read-only;
// one synthetic untracked file is created inside the verified fixture.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createNativeClick } from "./e2e-native-click.mjs";

const norm = (p) =>
  /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(p)
    ? p.replace(/\\/g, "/").toLowerCase().replace(/\/+$/, "")
    : p.replace(/\/+$/, "");
const tabId = (p) => JSON.stringify(["repository", norm(p)]);

export async function testNativeWorktree(args) {
  await testOneNativeWorktree(args, "dirty");
  await testOneNativeWorktree(args, "clean");
}

async function testOneNativeWorktree(
  { api, dom, until, git, repo, out, record },
  mode,
) {
  assert.ok(["dirty", "clean"].includes(mode));
  const clean = mode === "clean";
  const root = path.join(process.env.GE_NATIVE_DIR, "home");
  assert.equal(
    realpathSync(repo),
    realpathSync(path.join(root, "FixtureCheckout")),
  );
  const linkedName = clean ? "FixtureLinkedClean" : "FixtureLinked";
  const linked = path.join(root, linkedName);
  const expectedRepo = norm(path.join(realpathSync(root), "FixtureCheckout"));
  const expectedLinked = norm(path.join(realpathSync(root), linkedName));
  const branch = clean ? "e2e-native-linked-clean" : "e2e-native-linked";
  const dirty = path.join(linked, "e2e-dirty.txt");
  const dirtyText = "fixture dirty changes; removal confirmation test\n";
  assert.ok(!existsSync(linked));
  assert.equal(git("remote"), "");
  assert.equal(git("branch", "--show-current"), "main");
  assert.equal(git("status", "--porcelain"), "");
  const head = git("rev-parse", "HEAD"),
    tree = git("write-tree");
  const before = git("worktree", "list", "--porcelain");
  assert.equal(
    before.split(/\r?\n/).filter((l) => l.startsWith("worktree ")).length,
    1,
  );
  assert.ok(!git("branch", "--list", branch));
  const mainContent = readFileSync(path.join(repo, "e2e-file.txt"), "utf8");

  const element = async (using, value) =>
    until(async () => {
      const e = await api("POST", "/element", { using, value });
      return e?.["element-6066-11e4-a52e-4f735466cecf"];
    }, "exact Worktree control " + value);
  // Every real click still acts only inside the original disposable fixture;
  // verify the main checkout remains clean and one allowed linked path exists
  // at most, even when a closing dialog makes the first click intercepted.
  const guard = () => {
    assert.equal(
      realpathSync(repo),
      realpathSync(path.join(root, "FixtureCheckout")),
    );
    assert.equal(git("remote"), "");
    assert.equal(git("branch", "--show-current"), "main");
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.equal(git("write-tree"), tree);
    assert.equal(git("status", "--porcelain"), "");
    const paths = git("worktree", "list", "--porcelain")
      .split(/\r?\n/)
      .filter((l) => l.startsWith("worktree "))
      .map((l) => norm(realpathSync(l.slice(9))));
    assert.ok(paths.length === 1 || paths.length === 2);
    assert.ok(paths.includes(expectedRepo));
    assert.ok(paths.every((p) => p === expectedRepo || p === expectedLinked));
    if (paths.includes(expectedLinked)) {
      assert.equal(norm(realpathSync(linked)), expectedLinked);
      const r = spawnSync("git", ["-C", linked, "rev-parse", "HEAD"], {
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout.trim(), head);
      const b = spawnSync("git", ["-C", linked, "branch", "--show-current"], {
        encoding: "utf8",
      });
      assert.equal(b.status, 0, b.stderr);
      assert.equal(b.stdout.trim(), branch);
      const st = spawnSync("git", ["-C", linked, "status", "--porcelain"], {
        encoding: "utf8",
      });
      assert.equal(st.status, 0, st.stderr);
      assert.ok(
        clean
          ? st.stdout.trim() === ""
          : ["", "?? e2e-dirty.txt"].includes(st.stdout.trim()),
      );
      if (st.stdout.trim() === "?? e2e-dirty.txt") {
        assert.equal(
          norm(realpathSync(dirty)),
          norm(path.join(expectedLinked, "e2e-dirty.txt")),
        );
        assert.equal(readFileSync(dirty, "utf8"), dirtyText);
      }
    }
  };
  const click = createNativeClick({
    api,
    dom,
    until,
    guard,
    label: "worktree",
  });
  const textButton = (text, scope = "") =>
    click(
      "xpath",
      (scope || "") +
        "//button[normalize-space(.)=" +
        JSON.stringify(text) +
        " and not(@disabled) and not(@aria-disabled='true')]",
    );
  const type = async (selector, value) => {
    const id = await element("css selector", selector);
    guard();
    if (
      (await dom(
        "return document.querySelector(" + JSON.stringify(selector) + ").value",
      )) !== ""
    )
      await api("POST", "/element/" + id + "/clear", {});
    const clicked = await click("css selector", selector);
    guard();
    await api("POST", "/element/" + clicked + "/value", {
      text: value,
      value: [...value],
    });
    await until(
      () =>
        dom(
          "return document.querySelector(" +
            JSON.stringify(selector) +
            ").value===" +
            JSON.stringify(value),
        ),
      "exact typed Worktree value",
    );
  };
  const shot = async (name) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    );
    writeFileSync(
      path.join(out, clean ? name.replace(".png", "-clean.png") : name),
      png,
    );
  };
  const buttonForTab = (wanted) =>
    `return Array.from(document.querySelectorAll('[data-work-tab][role="tab"]')).find(b=>b.getAttribute('data-work-tab')===${JSON.stringify(wanted)})?.id??null`;
  const isActive = (wanted) =>
    dom(
      `return Array.from(document.querySelectorAll('[data-work-tab][role="tab"]')).some(b=>b.getAttribute('data-work-tab')===${JSON.stringify(wanted)}&&b.getAttribute('aria-selected')==='true')`,
    );
  assert.equal(await isActive(tabId(repo)), true);
  // React Activity keeps hidden panels mounted. Mere DOM presence is not
  // proof that the Worktrees tab is visible, especially after Stash returns
  // to Changes. Require a rendered, non-empty page before its controls.
  const visibleWorktrees = () =>
    dom(`
    return [...document.querySelectorAll(".ge-worktrees-page")].some(page => {
      const r=page.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(page).visibility === "visible" &&
        !page.closest("[hidden]") && page.getClientRects().length > 0;
    });`);
  const openWorktrees = async () => {
    if (!(await visibleWorktrees())) await textButton("Worktrees");
    await until(visibleWorktrees, "actual visible Worktrees page");
  };
  await openWorktrees();
  // The primary checkout must have a correctly disabled Remove action.
  // Inspect its exact row and its actual accessible reason, never attempt it.
  const primaryProtected = await until(
    () =>
      dom(`
    const p = ${JSON.stringify(norm(repo))};
    const row = Array.from(document.querySelectorAll("li.ge-worktree-row")).find(r => {
      const b = r.querySelector("button[data-wt-page-path]");
      const value = b?.getAttribute("data-wt-page-path");
      if (!value) return false;
      return ${process.platform === "win32" ? 'value.replace(/\\\\/g,"/").toLowerCase()' : "value"} === p;
    });
    const remove = Array.from(row?.querySelectorAll("button") ?? []).find(b => b.innerText.trim() === "Remove");
    const reason = remove?.getAttribute("aria-describedby")?.split(/\\s+/).map(id => document.getElementById(id)?.textContent).join(" ");
    return !!remove && (remove.disabled || remove.getAttribute("aria-disabled") === "true") && reason?.includes("The primary worktree can't be removed.");
  `),
    "primary Worktree removal protected",
  );
  assert.equal(primaryProtected, true);
  await until(
    () =>
      dom(`
    const button=[...document.querySelectorAll(".ge-worktrees-page button")].find(b=>b.textContent.trim()==="New worktree" && b.getClientRects().length>0);
    if(!button || button.disabled)return false;
    const r=button.getBoundingClientRect(), hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return r.width>0 && r.height>0 && !!hit && (hit===button || button.contains(hit));
  `),
    "actual visible New worktree button hit target",
  );
  await textButton("New worktree");
  await until(
    () =>
      dom(
        "return Boolean(document.querySelector('#wt-new-branch'))&&Boolean(document.querySelector('#wt-path'))",
      ),
    "actual New worktree dialog",
  );
  await type("#wt-new-branch", branch);
  // The path is derived after branch typing; explicitly overwrite the
  // visible value with our safe, not-yet-existing fixture destination.
  await until(
    () => dom("return document.querySelector('#wt-path').value.length>0"),
    "derived path resolved",
  );
  await type("#wt-path", linked);
  await until(
    () =>
      dom(
        "return document.querySelector('#wt-base')?.innerText.trim()==='main'",
      ),
    "exact base main",
  );
  await shot("native-worktree-create.png");
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(git("worktree", "list", "--porcelain"), before);
  await textButton(
    "Create worktree",
    "//*[@data-slot='dialog-content' and @data-open]",
  );
  await until(
    () =>
      existsSync(path.join(linked, ".git")) &&
      git("worktree", "list", "--porcelain")
        .split(/\r?\n/)
        .filter((l) => l.startsWith("worktree ")).length === 2,
    "actual linked checkout creation",
  );
  const linkedGit = (...args) => {
    const r = spawnSync("git", ["-C", linked, ...args], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  assert.equal(realpathSync(linked), realpathSync(path.join(root, linkedName)));
  assert.equal(linkedGit("branch", "--show-current"), branch);
  assert.equal(linkedGit("rev-parse", "HEAD"), head);
  assert.equal(linkedGit("status", "--porcelain"), "");
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(git("write-tree"), tree);
  assert.equal(git("status", "--porcelain"), "");
  await until(
    () =>
      dom(
        'return Boolean(document.querySelector(\'[data-slot="dialog-content"][data-open] button[data-slot="dialog-close"]\'))',
      ),
    "real list dialog after creation",
  );
  await click(
    "css selector",
    '[data-slot="dialog-content"][data-open] button[data-slot="dialog-close"]',
  );
  await until(
    () =>
      dom(
        "return !document.querySelector('[data-slot=\"dialog-content\"][data-open]')",
      ),
    "Worktrees list dialog closed",
  );
  const linkedNorm = norm(linked);
  const rowPath = await until(
    () =>
      dom(
        `return Array.from(document.querySelectorAll("button[data-wt-page-path]")).map(b=>b.getAttribute("data-wt-page-path")).find(p=>${process.platform === "win32" ? 'p.replace(/\\\\/g,"/").toLowerCase()' : "p"}===${JSON.stringify(linkedNorm)})??null`,
      ),
    "exact linked row",
  );
  await shot("native-worktree-created.png");
  if (clean) {
    const search = '[aria-label="Search worktrees"]';
    await type(search, branch);
    await until(
      () =>
        dom(
          `const rows = [...document.querySelectorAll("button[data-wt-page-path]")]; return rows.length === 1 && rows[0].getAttribute("data-wt-page-path") === ${JSON.stringify(rowPath)}`,
        ),
      "exact filtered clean Worktree row",
    );
    // A non-matching search must not retain stale rows.
    await type(search, "no-matching-fixture-branch-20261227");
    await until(
      () =>
        dom(
          `return !document.querySelector("button[data-wt-page-path]") && document.querySelector(".ge-worktrees-page").innerText.includes("No matching worktrees.")`,
        ),
      "no phantom Worktree matches",
    );
    const searchId = await element("css selector", search);
    guard();
    await api("POST", "/element/" + searchId + "/clear", {});
    // WebKit WebDriver clear can leave a React-controlled value unchanged.
    // If the actual visible field still holds exactly the fixture search,
    // use the ordinary physical keyboard select-all/backspace gesture once.
    // Never inject a DOM value/onChange or alter the actual filter state.
    const afterClear = await dom(
      `const n=document.querySelector(${JSON.stringify(search)}); return {value:n?.value,focused:document.activeElement===n};`,
    );
    if (afterClear?.value !== "") {
      assert.equal(afterClear?.value, "no-matching-fixture-branch-20261227");
      const focused = await click("css selector", search);
      guard();
      assert.equal(
        await dom(
          `return document.hasFocus()&&document.activeElement===document.querySelector(${JSON.stringify(search)})`,
        ),
        true,
        "Only the actual fixture Worktree search may receive keyboard input",
      );
      if (process.platform === "linux") {
        // Use actual X11 key input in the isolated native runner rather than
        // WebKit WebDriver's ineffective clear command.
        const keys = spawnSync(
          "xdotool",
          ["key", "--clearmodifiers", "ctrl+a", "BackSpace"],
          { encoding: "utf8", timeout: 10000 },
        );
        assert.equal(keys.status, 0, keys.stderr);
      } else {
        const chord =
          (process.platform === "darwin" ? "\uE03D" : "\uE009") +
          "a\uE000\uE003";
        await api("POST", "/element/" + focused + "/value", {
          text: chord,
          value: [...chord],
        });
      }
    }
    writeFileSync(
      path.join(out, "native-worktree-search-clear.json"),
      JSON.stringify(
        {
          afterClear,
          afterKeyboard: await dom(
            `const n=document.querySelector(${JSON.stringify(search)});return {value:n?.value,focused:document.activeElement===n};`,
          ),
        },
        null,
        2,
      ) + "\n",
    );
    await until(
      () =>
        dom(
          `return document.querySelector(${JSON.stringify(search)}).value === "" && Array.from(document.querySelectorAll("button[data-wt-page-path]")).some(b => b.getAttribute("data-wt-page-path") === ${JSON.stringify(rowPath)})`,
        ),
      "cleared Worktree search restores exact row",
    );
  }
  await click(
    "css selector",
    "button[data-wt-page-path=" + JSON.stringify(rowPath) + "]",
  );
  await until(
    () => isActive(tabId(linked)),
    "exact linked Repository tab active",
  );
  await shot("native-worktree-opened.png");
  if (!clean)
    record(
      "GE-WT-001",
      "real GUI creates worktree on exact branch, opens exact checkout tab",
      { branch, head, mainIndexUnchanged: true, linkedHeadVerified: true },
    );

  // Only inside this verified new linked path, create synthetic dirty data.
  assert.ok(!existsSync(dirty));
  if (!clean) writeFileSync(dirty, dirtyText, { flag: "wx" });
  assert.equal(
    linkedGit("status", "--porcelain"),
    clean ? "" : "?? e2e-dirty.txt",
  );
  const origTab = await until(
    () => dom(buttonForTab(tabId(repo))),
    "exact original repo tab",
  );
  await click("css selector", "button[id=" + JSON.stringify(origTab) + "]");
  await until(() => isActive(tabId(repo)), "main Repository tab active");
  await openWorktrees();
  const rowXPath =
    "//li[contains(concat(' ',normalize-space(@class),' '),' ge-worktree-row ')][.//button[@data-wt-page-path='" +
    rowPath +
    "']]";
  const remove = () => textButton("Remove", rowXPath);
  const dialog = "//*[@data-slot='dialog-content' and @data-open]";
  const preview = () =>
    until(
      () =>
        dom(
          "return Array.from(document.querySelectorAll('[data-slot=\"dialog-content\"][data-open] [aria-label=\"Files with uncommitted changes\"] li')).some(li=>li.innerText.includes('e2e-dirty.txt'))",
        ),
      "dirty exact-file removal preview",
    );
  if (clean) {
    await remove();
    await until(
      () =>
        dom(
          `const dlg = document.querySelector('[data-slot="dialog-content"][data-open]'); const remove = Array.from(dlg?.querySelectorAll("button") ?? []).find(b => b.innerText.trim() === "Remove worktree"); return !!remove && !remove.disabled && remove.getAttribute("aria-disabled") !== "true" && !dlg.querySelector('[aria-label="Files with uncommitted changes"]') && !dlg.innerText.includes("Checking for uncommitted changes")`,
        ),
      "actual verified clean removal preview",
    );
    await shot("native-worktree-remove-preview.png");
    assert.equal(
      realpathSync(linked),
      realpathSync(path.join(root, linkedName)),
    );
    assert.equal(linkedGit("status", "--porcelain"), "");
    assert.equal(git("rev-parse", "HEAD"), head);
    await textButton("Remove worktree", dialog);
  } else {
    await remove();
    await preview();
    await shot("native-worktree-remove-preview.png");
    await textButton("Cancel", dialog);
    await until(
      () =>
        dom(
          "return !document.querySelector('[data-slot=\"dialog-content\"][data-open]')",
        ),
      "Cancel closes dirty preview",
    );
    assert.equal(readFileSync(dirty, "utf8"), dirtyText);
    assert.equal(linkedGit("status", "--porcelain"), "?? e2e-dirty.txt");
    assert.equal(
      git("worktree", "list", "--porcelain")
        .split(/\r?\n/)
        .filter((l) => l.startsWith("worktree ")).length,
      2,
    );
    // Reopen and explicitly confirm the force removal of only OUR test checkout.
    await remove();
    await preview();
    assert.equal(
      realpathSync(linked),
      realpathSync(path.join(root, linkedName)),
    );
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.equal(linkedGit("branch", "--show-current"), branch);
    await textButton("Force remove", dialog);
  }
  await until(
    () =>
      !existsSync(linked) &&
      git("worktree", "list", "--porcelain")
        .split(/\r?\n/)
        .filter((l) => l.startsWith("worktree ")).length === 1,
    "actual linked checkout removed",
    60000,
  );
  assert.equal(git("rev-parse", "refs/heads/" + branch), head);
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(git("write-tree"), tree);
  assert.equal(git("status", "--porcelain"), "");
  assert.equal(
    readFileSync(path.join(repo, "e2e-file.txt"), "utf8"),
    mainContent,
  );
  await until(
    () =>
      dom(
        `return !Array.from(document.querySelectorAll("button[data-wt-page-path]")).some(b=>b.getAttribute("data-wt-page-path")===${JSON.stringify(rowPath)})`,
      ),
    "removed row absent",
  );
  await shot("native-worktree-removed.png");
  record(
    "GE-WT-002",
    clean
      ? "real clean linked-worktree removal preserves primary checkout and branch; primary removal disabled"
      : "real dirty linked-worktree preview cancel preserves data; explicit force remove keeps main checkout and branch",
    {
      ...(clean
        ? {
            primaryRemovalDisabled: true,
            cleanPreviewVerified: true,
            branchBeforeRemoval: branch,
            repoSearchExact: true,
            noPhantomSearchMatch: true,
            searchClearRestored: true,
          }
        : { cancelPreservedDirtyFile: true }),
      mainHeadUnchanged: true,
      mainIndexUnchanged: true,
      branchRetained: true,
      linkedRemoved: true,
    },
  );
}
