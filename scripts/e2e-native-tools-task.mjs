// Native task execution through actual Repo Tools and PTY. Only a synthetic
// private local Bash file and one exclusive receipt; no provider or user shell.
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
import { exactPath, fixtureSnapshot } from "./e2e-native-git-gap-fixtures.mjs";
import {
  fixtureProcesses,
  safeProfile,
} from "./e2e-native-profile-restart.mjs";
import { assertSupplementalIsolation } from "./e2e-native-supplemental.mjs";

const name = "Fixture native task";
const defaults = "--preview";
const args = '--label "hello world" | $FIXTURE';
const argv = ["--label", "hello world", "|", "$FIXTURE"];
const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'";
export function createTaskFixture(root, repo) {
  exactPath(root);
  assert.equal(repo, path.join(root, "home", "FixtureCheckout"));
  exactPath(repo);
  const dir = path.join(root, "native-task-fixture");
  assert.equal(existsSync(dir), false);
  mkdirSync(dir, { mode: 0o700 });
  const file = path.join(dir, "fixture-task.sh");
  const receipt = path.join(dir, "receipt.bin");
  const body = [
    "#!/bin/bash",
    "set -eu -o noclobber",
    '[[ "$PWD" == ' + quote(repo) + " ]] || exit 91",
    'printf "%s\\0" "$PWD" "$@" > ' + quote(receipt),
    'printf "%s\\n" "Fixture native task completed"',
    "",
  ].join("\n");
  writeFileSync(file, body, { flag: "wx", mode: 0o700 });
  exactPath(file, false);
  return { file, receipt, body };
}

export function readTaskReceipt(f, repo) {
  exactPath(f.receipt, false);
  const observed = readFileSync(f.receipt).toString("utf8").split("\0");
  assert.deepEqual(
    observed,
    [repo, ...argv, ""],
    "exact actual cwd and literal argv",
  );
  return { cwd: observed[0], argv: observed.slice(1, -1) };
}

export async function testNativeToolsTask({
  api,
  dom,
  until,
  repo,
  out,
  record,
}) {
  assertSupplementalIsolation();
  const root = realpathSync(process.env.GE_NATIVE_DIR);
  const bin = realpathSync(process.env.GE_NATIVE_BIN);
  const f = createTaskFixture(root, repo);
  const before = fixtureSnapshot(repo, "e2e-file.txt");
  const guard = () => {
    exactPath(f.file, false);
    assert.equal(readFileSync(f.file, "utf8"), f.body);
    assert.deepEqual(fixtureSnapshot(repo, "e2e-file.txt"), before);
  };
  const click = createNativeClick({
    api,
    dom,
    until,
    guard,
    label: "native Tools task",
  });
  const css = (s) => click("css selector", s);
  const xp = (s) => click("xpath", s);
  const dialogButton = (s) =>
    xp(
      '//*[@role="dialog"]//button[normalize-space(.)=' +
        JSON.stringify(s) +
        "]",
    );
  const button = (s) =>
    xp("//button[normalize-space(.)=" + JSON.stringify(s) + "]");
  const visible = (selector) =>
    dom(
      "return [...document.querySelectorAll(" +
        JSON.stringify(selector) +
        ")].filter(n=>n.getClientRects().length>0 && getComputedStyle(n).visibility==='visible').length",
    );
  const profile = safeProfile(
    root,
    await api("POST", "/execute/async", {
      script:
        "const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",
      args: [],
    }),
  );
  const config = () =>
    JSON.parse(readFileSync(path.join(profile, "scripts.json"), "utf8")).config;
  const saved = () => config().tasks.find((t) => t.name === name);
  const noRun = () => {
    guard();
    assert.equal(
      existsSync(f.receipt),
      false,
      "task executed without explicit Run",
    );
  };
  const xd = (...a) => {
    const r = spawnSync("xdotool", a, { encoding: "utf8", timeout: 10000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const fill = async (selector, value) => {
    await css(selector);
    guard();
    const owns = fixtureProcesses({ root, bin });
    assert.equal(owns.length, 1);
    assert.equal(xd("getwindowpid", xd("getactivewindow")), owns[0].pid);
    assert.equal(
      await dom(
        "return document.hasFocus() && document.activeElement===document.querySelector(" +
          JSON.stringify(selector) +
          ")",
      ),
      true,
    );
    xd("key", "--clearmodifiers", "ctrl+a", "BackSpace");
    assert.equal(
      await dom(
        "return document.activeElement===document.querySelector(" +
          JSON.stringify(selector) +
          ") && document.activeElement.value===''",
      ),
      true,
    );
    assert.equal(xd("getwindowpid", xd("getactivewindow")), owns[0].pid);
    xd("type", "--clearmodifiers", "--", value);
    await until(
      () =>
        dom(
          "return document.querySelector(" +
            JSON.stringify(selector) +
            ")?.value===" +
            JSON.stringify(value),
        ),
      "exact typed task field " + selector,
    );
  };
  await css('button[aria-label="Repository tools"]');
  await fill('input[aria-label="Find a tool"]', "Tasks");
  await xp('//*[@role="menuitem"][.//span[normalize-space(.)="Tasks"]]');
  await until(
    () => visible('[data-repo-tab="tasks"]'),
    "actual native Tasks panel",
  );
  await button("Enable task running");
  await until(
    () => visible('button[aria-label="New task"]'),
    "explicit task feature enable",
  );
  noRun();
  await css('button[aria-label="New task"]');
  await until(() => visible("#task-name"), "actual task editor");
  await until(
    () =>
      dom(
        "return document.querySelector('#task-scope')?.textContent.includes('This repository — FixtureCheckout') && document.querySelector('#task-interpreter')?.textContent.includes('Bash')",
      ),
    "default exact repo scope and Bash interpreter",
  );
  await fill("#task-name", name);
  await fill("#task-path", f.file);
  await fill("#task-args", defaults);
  await dialogButton("Create task");
  await until(() => {
    try {
      return (
        saved()?.scope === path.join(repo, ".git") || saved()?.scope === repo
      );
    } catch {
      return false;
    }
  }, "actual repo-scoped task persisted");
  assert.equal(saved().interpreter, "bash");
  assert.equal(saved().source.kind, "file");
  assert.equal(saved().source.path, f.file);
  assert.equal(saved().args, defaults);
  assert.equal(saved().confirmBeforeRun, true);
  noRun();
  const row =
    '[role="group"][aria-label="Tasks"] button[data-row=' +
    JSON.stringify(saved().id) +
    "]";
  const confirm = async () => {
    await css(row);
    await until(
      () =>
        dom(
          "return [...document.querySelectorAll('[role=dialog]')].some(n=>n.getClientRects().length&&n.innerText.includes(" +
            JSON.stringify("Run “" + name + "”?") +
            ")&&[...n.querySelectorAll('span')].some(p=>p.getClientRects().length>0&&getComputedStyle(p).visibility==='visible'&&p.textContent===" +
            JSON.stringify(f.file) +
            "))",
        ),
      "visible exact task confirmation and selected script",
    );
    noRun();
    assert.deepEqual(saved().runConfirmedIn, []);
  };
  await confirm();
  await dialogButton("Cancel");
  await until(
    async () => !(await visible('[role="dialog"]')),
    "cancel closes actual Run dialog",
  );
  noRun();
  assert.deepEqual(saved().runConfirmedIn, []);
  record(
    "GE-INT-003",
    "actual native Tools registers repo-scoped private Bash task and Cancel preserves no PTY execution or confirmation",
    { scope: saved().scope, source: f.file, defaults, receiptAbsent: true },
  );
  await confirm();
  await fill("#run-args", args);
  await dialogButton("Run");
  await until(
    () => existsSync(f.receipt),
    "real PTY child exact private receipt",
  );
  await until(
    () =>
      dom(
        "return [...document.querySelectorAll('[data-repo-tab=tasks] span')].some(n=>n.getClientRects().length&&n.textContent==='Exited · 0')",
      ),
    "actual native task zero exit visible",
  );
  const received = readTaskReceipt(f, repo);
  assert.equal(saved().args, defaults);
  guard();
  writeFileSync(
    path.join(out, "native-task-receipt.json"),
    JSON.stringify(received, null, 2) + "\n",
  );
  record(
    "GE-INT-003",
    "actual native Run spawns private Bash with exact literal argv and cwd, visible zero exit, saved defaults and Git unchanged",
    {
      ...received,
      exitCode: 0,
      savedDefaults: defaults,
      syntheticLocalOnly: true,
    },
  );
}
