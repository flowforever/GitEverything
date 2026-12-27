import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  exactRecent,
  exactRepositoryRow,
  fixtureProcesses,
  newProcessIdentity,
  parseProcessStart,
  reopenDurableRepositoryByKeys,
  safeProfile,
} from "./e2e-native-profile-restart.mjs";

function stat(pid, start, state = "S") {
  return `${pid} (ge) name (with spaces)) ${state} ${Array(18).fill(0).join(" ")} ${start} 0 0`;
}
test("process identity handles comm with spaces and parens, including PID reuse", () => {
  const old = parseProcessStart(stat("123", "987"), "123");
  assert.deepEqual(old, { pid: "123", start: "987", state: "S" });
  assert.equal(newProcessIdentity(old, [old]), false);
  assert.equal(newProcessIdentity(old, []), false);
  assert.equal(
    newProcessIdentity(old, [{ pid: "123", start: "988", state: "S" }]),
    true,
  );
  assert.equal(
    newProcessIdentity(old, [{ pid: "124", start: "987", state: "S" }]),
    true,
  );
  assert.equal(
    newProcessIdentity(old, [old, { pid: "124", start: "987", state: "S" }]),
    false,
  );
  assert.throws(() => parseProcessStart(stat("123", "987"), "124"));
});
test("fixture process enumeration checks ownership of exact executable only", () => {
  if (process.platform === "win32") return;
  const dir = mkdtempSync(path.join(os.tmpdir(), "native-profile-proc-"));
  try {
    const root = path.join(dir, "fixture"),
      proc = path.join(dir, "proc"),
      bin = path.join(root, "gitdesktop");
    mkdirSync(root);
    mkdirSync(proc);
    const own = (pid, exe, home, state = "S") => {
      const p = path.join(proc, pid);
      mkdirSync(p);
      symlinkSync(exe, path.join(p, "exe"));
      // Deliberately omitted on nonfixture process. Its environment/stat must never be read.
      if (exe !== bin) return;
      writeFileSync(
        path.join(p, "environ"),
        [
          "HOME=" + home,
          "XDG_CONFIG_HOME=" + path.join(root, "config"),
          "XDG_DATA_HOME=" + path.join(root, "data"),
        ].join("\0"),
      );
      writeFileSync(path.join(p, "stat"), stat(pid, "123", state));
    };
    own("8", "/unrelated/executable", "/wrong");
    own("9", bin, path.join(root, "home"));
    own("10", bin, path.join(root, "home"), "Z");
    assert.deepEqual(fixtureProcesses({ root, bin, proc }), [
      { pid: "9", start: "123", state: "S" },
    ]);
    own("11", bin, "/some-other-home");
    assert.throws(
      () => fixtureProcesses({ root, bin, proc }),
      /strictly equal/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("exact recent registration rejects duplicates, missing data and wrong checkout", () => {
  const p = "/isolated/fixture";
  assert.equal(exactRecent({ recentRepos: [{ path: p }] }, p), true);
  for (const settings of [
    null,
    {},
    { recentRepos: [] },
    { recentRepos: [{ path: "/wrong" }] },
    { recentRepos: [{ path: p }, { path: p }] },
  ])
    assert.equal(exactRecent(settings, p), false);
});
test("profile containment rejects outside directory and linked escape", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "native-profile-path-"));
  try {
    const root = path.join(dir, "fixture"),
      inside = path.join(root, "data"),
      outside = path.join(dir, "outside");
    mkdirSync(inside, { recursive: true });
    mkdirSync(outside);
    assert.equal(safeProfile(root, inside), realpathForTest(inside));
    assert.throws(() => safeProfile(root, outside));
    if (process.platform !== "win32") {
      symlinkSync(outside, path.join(root, "escape"));
      assert.throws(() => safeProfile(root, path.join(root, "escape")));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
function realpathForTest(p) {
  return safeProfile(path.dirname(p), p);
}

const repo = "/fixture/FixtureCheckout";
const before = {
  repositoryTabs: 1,
  repositoryBinding: "Control+T",
  documentFocused: true,
  active: ["home"],
  rows: [],
};
const row = {
  path: repo,
  options: 1,
  id: "exact-repository-option",
  selected: false,
};
const visible = {
  ...before,
  active: ["repositories"],
  rows: [row],
  filters: 1,
  filter: {
    binding: "Control+F",
    focused: false,
    value: "",
    activeDescendant: null,
  },
};
const focused = { ...visible, filter: { ...visible.filter, focused: true } };
const selected = {
  ...focused,
  rows: [{ ...row, selected: true }],
  filter: { ...focused.filter, activeDescendant: row.id },
};
async function keyJourney(snapshots) {
  const issued = [],
    stages = [];
  let current = 0;
  const snapshot = async () =>
    snapshots[Math.min(current++, snapshots.length - 1)];
  try {
    await reopenDurableRepositoryByKeys({
      repo,
      snapshot,
      key: async (k) => issued.push(k),
      until: async (fn) => {
        for (let i = 0; i < 2; i++) if (await fn()) return;
        throw Error("guard timeout");
      },
      observe: (stage) => stages.push(stage),
    });
    return { issued, stages };
  } catch (error) {
    return { issued, stages, error };
  }
}
test("after 90% native restart only configured Ctrl+T, exact focused filter, selected row and Enter are issued", async () => {
  const r = await keyJourney([
    before,
    visible,
    visible,
    focused,
    selected,
    selected,
  ]);
  assert.deepEqual(r.issued, ["ctrl+t", "ctrl+f", "Down", "Return"]);
  assert.equal(r.stages.at(-1), "before-enter");
  assert.equal(r.error, undefined);
});
test("wrong configured shortcut or My Work still selected cannot be admitted as durable repo registration", async () => {
  let r = await keyJourney([{ ...before, repositoryBinding: "Control+2" }]);
  assert.deepEqual(r.issued, []);
  assert.ok(r.error);
  r = await keyJourney([before, { ...visible, active: ["home"] }]);
  assert.deepEqual(r.issued, ["ctrl+t"]);
  assert.ok(r.error);
});
test("wrong/duplicate/hidden repository row, wrong input focus or stale active descendant rejects native Enter", async () => {
  for (const x of [
    { ...visible, rows: [row, row] },
    { ...visible, rows: [{ ...row, path: "/wrong" }] },
    { ...visible, rows: [{ ...row, options: 2 }] },
  ]) {
    const r = await keyJourney([before, x]);
    assert.deepEqual(r.issued, ["ctrl+t"]);
    assert.ok(r.error);
  }
  const noFocus = await keyJourney([
    before,
    visible,
    visible,
    { ...focused, filter: { ...focused.filter, focused: false } },
  ]);
  assert.deepEqual(noFocus.issued, ["ctrl+t", "ctrl+f"]);
  assert.ok(noFocus.error);
  const stale = await keyJourney([
    before,
    visible,
    visible,
    focused,
    selected,
    { ...selected, filter: { ...selected.filter, activeDescendant: "wrong" } },
  ]);
  assert.deepEqual(stale.issued, ["ctrl+t", "ctrl+f", "Down"]);
  assert.ok(stale.error);
  assert.equal(exactRepositoryRow(selected, repo, true), true);
});
