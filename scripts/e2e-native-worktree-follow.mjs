// Native user-facing Follow Latest and activity lifecycle, shipped real hook
// process fed synthetic provider events and actual fixture file edits. No
// direct app mutation IPC; GUI scopes/config are actual controls. No real
// provider account or physical tray/screen-reader claim.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  assertHookSilent,
  hookInvocation,
  nativeHookPaths,
} from "./e2e-native-agent-progress.mjs";
import { createNativeClick } from "./e2e-native-click.mjs";
import {
  exactPath,
  fixtureGit,
  fixtureSnapshot,
} from "./e2e-native-git-gap-fixtures.mjs";
import { fixtureProcesses } from "./e2e-native-profile-restart.mjs";
import { assertSupplementalIsolation } from "./e2e-native-supplemental.mjs";

export const followFiles = Object.freeze([
  "e2e-follow-a.txt",
  "e2e-follow-b.txt",
  "e2e-follow-c.txt",
  "e2e-follow-d.txt",
  "e2e-follow-e.txt",
  "e2e-follow-f.txt",
]);
export function hookPatch(files) {
  assert.ok(
    files.length > 0 &&
      new Set(files).size === files.length &&
      files.every((p) => followFiles.includes(p)),
  );
  return {
    command:
      "*** Begin Patch\n" +
      files
        .map((p) => "*** Add File: " + p + "\n+Synthetic observed " + p + "\n")
        .join("") +
      "*** End Patch",
  };
}
export function exactFollowStatus(status, initial, created) {
  return (
    Array.isArray(created) &&
    created.every((p) => followFiles.includes(p)) &&
    new Set(created).size === created.length &&
    JSON.stringify(status.split("\n").filter(Boolean).sort()) ===
      JSON.stringify(
        [
          ...initial.split("\n").filter(Boolean),
          ...created.map((p) => "?? " + p),
        ].sort(),
      )
  );
}
// The product intentionally drops observed batches on ordinary pointer/keyboard
// input. Open the Activity strip using a disposable completed probe, then focus
// the actual Changes filter BEFORE the fresh report under test. Never reuse
// the probe's toolUseId or bypass user-interruption behavior.
export async function runFocusedFollowBatch({
  hook,
  waitActive,
  waitRecent,
  openFollow,
  focusFilter,
  assertNoGit,
  files,
}) {
  assert.doesNotThrow(() => hookPatch(files));
  const probe = "fixture-follow-probe";
  const batch = "fixture-follow-batch";
  hook("PreToolUse", probe, files);
  await waitActive();
  await assertNoGit();
  await openFollow();
  hook("PostToolUse", probe, files);
  await waitRecent();
  await focusFilter();
  hook("PreToolUse", batch, files);
  await waitActive();
  await assertNoGit();
  hook("PostToolUse", batch, files);
  await waitRecent();
  await assertNoGit();
}

export async function testNativeWorktreeFollow({
  api,
  dom,
  until,
  repo,
  out,
  record,
}) {
  assertSupplementalIsolation();
  const root = process.env.GE_NATIVE_DIR,
    env = nativeHookPaths(root, process.env.HOME, process.env.GE_NATIVE_BIN);
  assert.equal(repo, path.join(env.home, "FixtureCheckout"));
  exactPath(repo);
  const before = fixtureSnapshot(repo, "e2e-file.txt");
  const fixture = { repo, worktree: repo };
  const created = [];
  const hookfile = path.join(env.home, ".codex", "hooks.json");
  assert.equal(existsSync(hookfile), false, "fresh isolated Codex config only");
  for (const p of followFiles)
    assert.equal(existsSync(path.join(repo, p)), false);
  const guard = () => {
    exactPath(repo);
    const now = fixtureSnapshot(repo, "e2e-file.txt");
    for (const k of [
      "branch",
      "head",
      "refs",
      "index",
      "stash",
      "config",
      "bytes",
    ])
      assert.equal(now[k], before[k], "unexpected original Git metadata " + k);
    assert.equal(
      exactFollowStatus(now.status, before.status, created),
      true,
      "unexpected working tree changes",
    );
    for (const p of created) {
      const file = path.join(repo, p);
      exactPath(file, false);
      assert.equal(
        readFileSync(file, "utf8"),
        "Synthetic observed " + p + "\n",
      );
    }
  };
  const click = createNativeClick({
    api,
    dom,
    until,
    guard,
    label: "native Worktree follow",
  });
  const css = (s) => click("css selector", s);
  const text = (s) =>
    click("xpath", "//button[normalize-space(.)=" + JSON.stringify(s) + "]");
  const settingsTab = '[data-work-tab="settings"]',
    repoTab =
      "[data-work-tab=" +
      JSON.stringify(JSON.stringify(["repository", repo])) +
      "]";
  const activity = "summary[data-agent-follow-control]",
    sync = "[role=switch][data-agent-follow-control]";
  const row = (p) => "[data-row=" + JSON.stringify("unstaged:" + p) + "]";
  const filter = 'input[placeholder="Filter"]';
  const selected = () =>
    dom(
      "return [...document.querySelectorAll('[data-row][aria-selected=true]')].filter(n=>n.getClientRects().length>0).map(n=>n.getAttribute('data-row'))",
    );
  const exactSelect = (p) =>
    until(
      async () =>
        JSON.stringify(await selected()) === JSON.stringify(["unstaged:" + p]),
      "actual selected exact Git-confirmed file " + p,
      35000,
    );
  const visible = (p) =>
    dom("return !!document.querySelector(" + JSON.stringify(row(p)) + ")");
  const scopeState = (state) =>
    dom(
      "const b=document.querySelector(" +
        JSON.stringify(
          'button[aria-label="' +
            (state ? "Stop tracking" : "Track repository") +
            ': FixtureCheckout"]',
        ) +
        ");return !!b&&!b.disabled&&b.getAttribute('aria-pressed')===" +
        JSON.stringify(String(state)),
    );
  async function openSettings() {
    if (
      await dom(
        "return !!document.querySelector(" + JSON.stringify(settingsTab) + ")",
      )
    )
      await css(settingsTab);
    else {
      guard();
      const processes = fixtureProcesses({
        root: realpathSync(root),
        bin: env.binary,
      });
      assert.equal(processes.length, 1);
      const xd = (...args) => {
        const r = spawnSync("xdotool", args, {
          encoding: "utf8",
          timeout: 10000,
        });
        assert.equal(r.status, 0, r.stderr);
        return r.stdout.trim();
      };
      assert.equal(await dom("return document.hasFocus()"), true);
      assert.equal(xd("getwindowpid", xd("getactivewindow")), processes[0].pid);
      xd("key", "--clearmodifiers", "ctrl+comma");
    }
    await until(
      () =>
        dom(
          "return document.querySelector('[data-work-tab=settings]')?.getAttribute('aria-selected')==='true'",
        ),
      "actual Settings tab",
    );
    await css(
      'nav[aria-label="Settings sections"] button[data-rail-item="agent-integrations"]',
    );
  }
  async function openChanges() {
    await css(repoTab);
    await until(
      () =>
        dom(
          "return document.querySelector(" +
            JSON.stringify(repoTab) +
            ")?.getAttribute('aria-selected')==='true'",
        ),
      "exact fixture Changes tab",
    );
  }
  async function track(on) {
    await until(
      () => scopeState(!on),
      "actual prior repository tracking state",
    );
    await css(
      'button[aria-label="' +
        (on ? "Track repository" : "Stop tracking") +
        ': FixtureCheckout"]',
    );
    await until(
      () => scopeState(on),
      "actual changed repository tracking state",
    );
  }
  const hook = (event, call, files) => {
    guard();
    const x = hookInvocation(
      env,
      fixture,
      "codex",
      repo,
      event,
      call,
      "apply_patch",
      hookPatch(files),
      {},
    );
    const r = spawnSync(x.binary, x.argv, x.options);
    assertHookSilent(r);
  };
  const add = (p) => {
    guard();
    assert.ok(followFiles.includes(p) && !created.includes(p));
    const file = path.join(repo, p);
    assert.equal(existsSync(file), false);
    writeFileSync(file, "Synthetic observed " + p + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    created.push(p);
    guard();
  };
  const shot = async (name) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
    );
    writeFileSync(
      path.join(out, "native-worktree-follow-" + name + ".png"),
      png,
    );
  };
  const activeVisible = () =>
    dom(
      "return !!document.querySelector(" +
        JSON.stringify(activity) +
        ")?.innerText.includes('Editing in this worktree')",
    );
  const recentVisible = () =>
    dom(
      "return !!document.querySelector(" +
        JSON.stringify(activity) +
        ")?.innerText.includes('Recent agent activity')",
    );
  const switchState = (v) =>
    dom(
      "return document.querySelector(" +
        JSON.stringify(sync) +
        ")?.getAttribute('aria-checked')===" +
        JSON.stringify(String(v)),
    );
  const openActivity = async () => {
    const opened = await dom(
      "return document.querySelector(" +
        JSON.stringify(activity) +
        ")?.parentElement?.open===true",
    );
    if (!opened) await css(activity);
    await until(
      () =>
        dom(
          "const n=document.querySelector(" +
            JSON.stringify(sync) +
            ");return !!n&&n.getClientRects().length>0",
        ),
      "actual activity follow switch visible",
    );
  };
  await openSettings();
  await track(true);
  const providerControl = (verb) =>
    '//p[normalize-space(.)="Codex"]/ancestor::div[.//button[normalize-space(.)=' +
    JSON.stringify(verb) +
    "]][1]//button[normalize-space(.)=" +
    JSON.stringify(verb) +
    "]";
  await click("xpath", providerControl("Connect"));
  await until(
    () =>
      dom(
        "return [...document.querySelectorAll('[role=dialog]')].some(n=>n.innerText.includes('Install local hooks')&&n.innerText.includes(" +
          JSON.stringify(hookfile) +
          "))",
      ),
    "actual exact isolated hook installation preview",
  );
  await text("Install hooks");
  await until(
    () =>
      existsSync(hookfile) &&
      readFileSync(hookfile, "utf8").includes(
        "giteverything-agent-progress-v1",
      ),
    "actual hook installed by UI",
  );
  assert.ok(
    lstatSync(hookfile).isFile() && !lstatSync(hookfile).isSymbolicLink(),
  );
  await openChanges();
  await css(row("e2e-file.txt"));
  await exactSelect("e2e-file.txt");
  const [a, b, c, d, e, f] = followFiles;
  await runFocusedFollowBatch({
    hook,
    files: [a, b],
    waitActive: () => until(activeVisible, "actual pending hook shows editing"),
    waitRecent: () =>
      until(recentVisible, "actual completed hook editing pulse ends"),
    openFollow: async () => {
      await openActivity();
      assert.equal(await switchState(true), true);
    },
    focusFilter: async () => {
      await css(filter);
      await until(
        () =>
          dom(
            "return document.activeElement===document.querySelector(" +
              JSON.stringify(filter) +
              ")",
          ),
        "actual user filter focus before the fresh hook batch",
      );
    },
    assertNoGit: async () => {
      await exactSelect("e2e-file.txt");
      assert.equal(await visible(a), false);
      assert.equal(await visible(b), false);
      guard();
    },
  });
  await shot("report-before-git");
  add(a);
  await exactSelect(a);
  assert.equal(await visible(b), false);
  assert.equal(
    await dom(
      "return document.activeElement===document.querySelector(" +
        JSON.stringify(filter) +
        ")",
    ),
    true,
  );
  await shot("first-confirmed");
  add(b);
  await exactSelect(b);
  assert.equal(
    await dom(
      "return document.activeElement===document.querySelector(" +
        JSON.stringify(filter) +
        ")",
    ),
    true,
  );
  await shot("second-confirmed");
  guard();
  record(
    "GE-WT-003",
    "actual native shipped hook reports two files before Git; independently real Git-confirmed files follow in exact order without stealing actual filter focus",
    { files: [a, b], syntheticHookPayload: true, noProviderClaim: true },
  );
  record(
    "GE-WT-004",
    "actual native pending hook displays editing, completed hook switches to recent activity before Git edits",
    { pendingToReported: true, syntheticHookPayload: true, noTrayClaim: true },
  );
  await openActivity();
  await css(sync);
  await until(() => switchState(false), "actual Follow latest paused");
  await css(row(a));
  await exactSelect(a);
  hook("PreToolUse", "fixture-follow-paused", [c]);
  await until(activeVisible, "actual pending paused activity");
  add(c);
  hook("PostToolUse", "fixture-follow-paused", [c]);
  await until(recentVisible, "actual paused report");
  await until(() => visible(c), "actual independent paused Git row");
  await exactSelect(a);
  await openActivity();
  await css(sync);
  await until(() => switchState(true), "actual Follow latest resumed");
  await exactSelect(a);
  hook("PreToolUse", "fixture-follow-fresh", [d]);
  add(d);
  hook("PostToolUse", "fixture-follow-fresh", [d]);
  await exactSelect(d);
  assert.equal(
    await dom(
      "return document.activeElement===document.querySelector(" +
        JSON.stringify(sync) +
        ")",
    ),
    true,
  );
  await shot("pause-resume");
  guard();
  record(
    "GE-WT-003",
    "actual native Follow latest pause retains manual selection despite Git edit, resume does not replay old report and new confirmed edit follows",
    { paused: c, resumed: d, syntheticHookPayload: true },
  );
  await openSettings();
  await track(false);
  await openChanges();
  await until(
    () =>
      dom("return !document.querySelector(" + JSON.stringify(activity) + ")"),
    "actual observation scope disabled hides activity",
  );
  await css(row(a));
  await exactSelect(a);
  hook("PreToolUse", "fixture-follow-scopeoff", [e]);
  add(e);
  hook("PostToolUse", "fixture-follow-scopeoff", [e]);
  await until(() => visible(e), "actual Git still observes scoped-off file");
  await exactSelect(a);
  assert.equal(
    await dom(
      "return !document.querySelector(" + JSON.stringify(activity) + ")",
    ),
    true,
  );
  await openSettings();
  await track(true);
  await openChanges();
  hook("PreToolUse", "fixture-follow-reconnect", [f]);
  await until(activeVisible, "actual fresh activity after tracking re-enabled");
  add(f);
  hook("PostToolUse", "fixture-follow-reconnect", [f]);
  await until(recentVisible, "actual reconnected activity finishes");
  await until(() => visible(f), "actual reconnected Git file visible");
  await shot("scope-reconnect");
  guard();
  record(
    "GE-WT-004",
    "actual native observation scope disable hides active activity despite real Git edit; re-enable receives fresh pending/completed hook and exact Git row",
    {
      disabled: e,
      reconnected: f,
      syntheticHookPayload: true,
      trayFilterNotClaimed: true,
    },
  );
  await openSettings();
  await track(false);
  await click("xpath", providerControl("Disconnect"));
  await until(
    () =>
      dom(
        "return [...document.querySelectorAll('[role=dialog]')].some(n=>n.innerText.includes('Remove local hooks')&&n.innerText.includes(" +
          JSON.stringify(hookfile) +
          "))",
      ),
    "actual isolated disconnect preview",
  );
  await text("Remove hooks");
  await until(
    () =>
      !existsSync(hookfile) ||
      !readFileSync(hookfile, "utf8").includes(
        "giteverything-agent-progress-v1",
      ),
    "actual hook removed",
  );
  guard();
}
