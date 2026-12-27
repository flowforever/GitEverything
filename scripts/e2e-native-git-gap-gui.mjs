import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { createNativeClick } from "./e2e-native-click.mjs";
import {
  fixtureFile,
  seedBranchGap,
  seedDiscardConflict,
  seedTwoStashes,
} from "./e2e-native-git-gap-fixtures.mjs";
import { assertSupplementalIsolation } from "./e2e-native-supplemental.mjs";

async function harness(args, seed, label) {
  assertSupplementalIsolation();
  const { api, dom, until, repo, out } = args;
  const f = seed({ root: path.join(process.env.GE_NATIVE_DIR, "home"), repo });
  const tab = (p) =>
    "[data-work-tab=" + JSON.stringify(JSON.stringify(["repository", p])) + "]";
  const active = (p) =>
    dom(
      "return document.querySelector(" +
        JSON.stringify(tab(p)) +
        ")?.getAttribute('aria-selected')==='true'",
    );
  const click = createNativeClick({ api, dom, until, guard: f.guard, label });
  assert.equal(await active(repo), true);
  await click("css selector", tab(f.target));
  await until(() => active(f.target), "exact secondary clone tab");
  const exact = async (using, value) => {
    assert.equal(await active(f.target), true);
    return click(using, value);
  };
  await until(
    () => dom("return document.hasFocus()"),
    "actual focused clone UI",
  );
  f.guard();
  const refresh = spawnSync("xdotool", ["key", "--clearmodifiers", "ctrl+r"], {
    encoding: "utf8",
    timeout: 10000,
  });
  assert.equal(refresh.status, 0, refresh.stderr);
  const text = (label, scope = "") =>
    exact(
      "xpath",
      scope +
        "//button[normalize-space(.)=" +
        JSON.stringify(label) +
        " and not(@disabled) and not(@aria-disabled='true')]",
    );
  const dialog = (title) =>
    "//*[@data-slot='dialog-content' and @data-open and .//*[@data-slot='dialog-title' and normalize-space(.)=" +
    JSON.stringify(title) +
    "]]";
  const confirm = (title, label) => text(label, dialog(title));
  const shot = async (name, proof) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    );
    writeFileSync(path.join(out, name + ".png"), png);
    writeFileSync(
      path.join(out, name + ".json"),
      JSON.stringify(proof, null, 2) + "\n",
    );
  };
  return { f, click, active, exact, text, dialog, confirm, shot, tab };
}
export async function testNativeBranchGap(args) {
  const { api, dom, until, repo, record } = args;
  const { f, click, active, exact, text, dialog, confirm, shot, tab } =
    await harness(args, seedBranchGap, "branch-gap");
  const main = f.main,
    old = f.old;
  const invariant = (s) => {
    f.guard();
    assert.equal(s.refs, main.refs);
    assert.equal(s.stash, "");
    assert.equal(s.config, main.config);
  };
  const detached = () => {
    const s = f.snapshot();
    invariant(s);
    assert.equal(s.branch, "");
    assert.equal(s.head, old.head);
    assert.equal(s.index, old.index);
    assert.equal(s.status, "");
    assert.equal(s.bytes, old.bytes);
    return s;
  };
  await text("View history");
  const row = "[data-hash=" + JSON.stringify(old.head) + "]";
  const openCommitMenu = async () => {
    const id = await exact("css selector", row);
    assert.equal(await active(f.target), true);
    f.guard();
    // W3C physical right-click only, exact real visible history row.
    await api("POST", "/actions", {
      actions: [
        {
          type: "pointer",
          id: "native-history-pointer",
          parameters: { pointerType: "mouse" },
          actions: [
            {
              type: "pointerMove",
              duration: 0,
              origin: { "element-6066-11e4-a52e-4f735466cecf": id },
              x: 0,
              y: 0,
            },
            { type: "pointerDown", button: 2 },
            { type: "pointerUp", button: 2 },
          ],
        },
      ],
    });
    await api("DELETE", "/actions");
    await exact(
      "xpath",
      "//*[@role='menuitem' and normalize-space(.)='Checkout commit']",
    );
  };
  const title = "Check out commit " + old.head.slice(0, 7) + "?";
  await openCommitMenu();
  await confirm(title, "Cancel");
  assert.deepEqual(f.snapshot(), main);
  await openCommitMenu();
  await confirm(title, "Check out commit");
  await until(
    () =>
      f.g("rev-parse", "HEAD") === old.head &&
      f.g("branch", "--show-current") === "",
    "actual detached history checkout",
    60000,
  );
  const detachedState = detached();
  await until(
    () =>
      dom(
        "return [...document.querySelectorAll('button')].some(b=>b.textContent.trim()===" +
          JSON.stringify("Detached HEAD @ " + old.head.slice(0, 7)) +
          "&&b.getClientRects().length>0)",
      ),
    "actual detached branch label",
  );
  await shot("native-history-detached", {
    before: main,
    after: detachedState,
    cancelPreserved: true,
  });
  record(
    "GE-GIT-003",
    "actual History checkout cancel and confirmed exact detached commit",
    {
      main: main.head,
      detachedHead: old.head,
      cancelPreserved: true,
      exactDetachedBytes: true,
      refsUnchanged: true,
    },
  );
  await exact(
    "xpath",
    "//button[@aria-expanded and normalize-space(.)=" +
      JSON.stringify("Detached HEAD @ " + old.head.slice(0, 7)) +
      "]",
  );
  await exact("css selector", 'button[data-row="main"]');
  await until(
    () =>
      f.g("branch", "--show-current") === "main" &&
      f.g("rev-parse", "HEAD") === main.head,
    "actual return to main",
    60000,
  );
  assert.deepEqual(f.snapshot(), main);
  await text("Changes");
  const dirtyBytes = "Protected overlapping dirty branch fixture\n";
  await until(
    () =>
      dom(
        "return [...document.querySelectorAll('button[aria-expanded]')].some(b=>b.textContent.trim()==='main'&&b.getClientRects().length>0)",
      ),
    "actual main toolbar",
  );
  writeFileSync(f.file, dirtyBytes);
  const dirty = f.snapshot();
  assert.equal(dirty.status, " M " + fixtureFile);
  assert.equal(dirty.index, main.index);
  const dirtyGuard = () => assert.deepEqual(f.snapshot(), dirty);
  await until(
    () =>
      dom(
        "return !!document.querySelector('[data-row=\"unstaged:" +
          fixtureFile +
          "\"]')",
      ),
    "actual dirty watcher",
    45000,
  );
  await exact(
    "xpath",
    "//button[@aria-expanded and normalize-space(.)='main']",
  );
  await exact("css selector", 'button[data-row="synthetic-older-branch"]');
  const switchTitle = "You have changes in progress";
  await confirm(switchTitle, "Bring changes");
  await until(
    () =>
      dom(
        "return [...document.querySelectorAll('[data-slot=dialog-content][data-open]')].some(d=>d.innerText.includes(\"Bringing changes didn't work — git would overwrite them. Stash and switch instead.\")&&[...d.querySelectorAll('button')].some(b=>b.textContent.trim()==='Bring changes'&&(b.disabled||b.getAttribute('aria-disabled')==='true')))",
      ),
    "actual overlapping checkout refusal and disabled retry",
    40000,
  );
  dirtyGuard();
  await shot("native-branch-overlap-refusal", {
    before: dirty,
    after: f.snapshot(),
    target: old.head,
  });
  await confirm(switchTitle, "Cancel");
  dirtyGuard();
  record(
    "GE-GIT-003",
    "actual dirty different-HEAD Bring changes refusal and Cancel retain exact branch, index, refs and working bytes",
    {
      head: main.head,
      target: old.head,
      exactDirtyBytes: true,
      refsAndIndexUnchanged: true,
      noStash: true,
      disabledBringAfterRefusal: true,
    },
  );
  await click("css selector", tab(repo));
  await until(() => active(repo), "original isolated fixture selected");
  dirtyGuard();
  f.guard();
}

export async function testNativeTwoStashPop(args) {
  const { api, dom, until, repo, record } = args;
  const { f, click, active, exact, text, confirm, shot, tab } = await harness(
    args,
    seedTwoStashes,
    "two-stash-pop",
  );
  const [latest, sibling] = f.stashes;
  const before = f.before;
  await exact(
    "xpath",
    "//button[@aria-expanded and normalize-space(.)='main']",
  );
  await exact("xpath", "//button[normalize-space(.)='View stashes (2)…']");
  const rows = () =>
    dom(
      "return [...document.querySelectorAll('[data-stash]')].filter(n=>n.getClientRects().length>0).map(n=>n.getAttribute('data-stash'))",
    );
  const expected = [latest.sha + ":0", sibling.sha + ":1"];
  await until(
    async () => JSON.stringify(await rows()) === JSON.stringify(expected),
    "exact two stash rows",
  );
  await exact(
    "css selector",
    "[data-stash=" + JSON.stringify(expected[0]) + "]",
  );
  await exact("css selector", 'button[aria-label="Pop stash@{0}"]');
  await confirm("Pop stash@{0}?", "Cancel");
  assert.deepEqual(f.snapshot(), before);
  assert.deepEqual(await rows(), expected);
  await exact("css selector", 'button[aria-label="Pop stash@{0}"]');
  await confirm("Pop stash@{0}?", "Pop stash");
  await until(
    () => f.g("stash", "list", "--format=%H") === sibling.sha,
    "actual selected stash Pop",
    60000,
  );
  await until(
    async () =>
      JSON.stringify(await rows()) === JSON.stringify([sibling.sha + ":0"]),
    "actual sibling now top slot",
    30000,
  );
  const after = f.snapshot();
  f.guard();
  assert.equal(after.head, before.head);
  assert.equal(after.branch, before.branch);
  assert.equal(after.index, before.index);
  assert.equal(after.status, " M " + fixtureFile);
  assert.equal(after.bytes, latest.content);
  assert.equal(after.stash, sibling.sha);
  assert.equal(
    after.refs,
    before.refs.replace(
      "refs/stash " + latest.sha,
      "refs/stash " + sibling.sha,
    ),
  );
  assert.equal(
    f.g("show", sibling.sha + ":" + fixtureFile),
    sibling.content.trimEnd(),
  );
  await shot("native-two-stash-pop", {
    before,
    after,
    latest,
    sibling,
    rows: await rows(),
  });
  record(
    "GE-GIT-004",
    "actual exact newest stash Pop preserves older sibling object and slot, Cancel preserves both",
    {
      popped: latest.sha,
      retained: sibling.sha,
      exactDirtyBytes: true,
      indexAndBranchUnchanged: true,
      cancelPreserved: true,
      siblingBytesUnchanged: true,
    },
  );
  await exact(
    "css selector",
    '[data-slot="dialog-content"][data-open] button[data-slot="dialog-close"]',
  );
  // Seed an isolated actual merge conflict only after recording successful Pop.
  // Exercise per-file Discard refusal, not operation-wide abort/reset.
  const conflict = seedDiscardConflict(f, after, sibling);
  const refresh = spawnSync("xdotool", ["key", "--clearmodifiers", "ctrl+r"], {
    encoding: "utf8",
    timeout: 10000,
  });
  assert.equal(refresh.status, 0, refresh.stderr);
  await text("Changes");
  const conflictSelector = '[data-row="unstaged:' + fixtureFile + '"]';
  const id = await exact("css selector", conflictSelector);
  f.guard();
  assert.deepEqual(f.snapshot(), conflict.snapshot);
  await api("POST", "/actions", {
    actions: [
      {
        type: "pointer",
        id: "native-conflict-file-pointer",
        parameters: { pointerType: "mouse" },
        actions: [
          {
            type: "pointerMove",
            duration: 0,
            origin: { "element-6066-11e4-a52e-4f735466cecf": id },
            x: 0,
            y: 0,
          },
          { type: "pointerDown", button: 2 },
          { type: "pointerUp", button: 2 },
        ],
      },
    ],
  });
  await api("DELETE", "/actions");
  await exact(
    "xpath",
    "//*[@role='menuitem' and normalize-space(.)='Discard changes…']",
  );
  await confirm("Discard changes?", "Discard");
  await until(
    () =>
      dom(
        `return [...document.querySelectorAll('[data-sonner-toast]')].some(n=>n.getClientRects().length>0&&n.innerText.includes("it's conflicted now, so resolve it in the conflict editor first")&&n.innerText.includes('Nothing was discarded.'))`,
      ),
    "actual per-file discard conflict refusal",
    30000,
  );
  assert.deepEqual(f.snapshot(), conflict.snapshot);
  assert.equal(f.g("ls-files", "-u"), conflict.stages);
  assert.equal(f.g("rev-parse", "MERGE_HEAD"), conflict.other);
  assert.equal(
    f.g("show", sibling.sha + ":" + fixtureFile),
    sibling.content.trimEnd(),
  );
  await shot("native-conflict-discard-refused", {
    before: conflict,
    after: f.snapshot(),
    sibling,
  });
  record(
    "GE-GIT-004",
    "actual conflicted per-file Discard refusal preserves all three unmerged index stages, exact conflict bytes and sibling stash",
    {
      head: conflict.snapshot.head,
      mergeHead: conflict.other,
      retainedStash: sibling.sha,
      indexStagesUnchanged: true,
      workingBytesUnchanged: true,
      specificRefusal: true,
    },
  );
  await click("css selector", tab(repo));
  await until(() => active(repo), "original fixture selected");
  f.guard();
}
