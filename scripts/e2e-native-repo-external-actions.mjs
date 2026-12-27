// Real native external-launch boundaries using private synthetic executable
// handlers. Validate actual OS child argv/cwd from receipts, not a real IDE or
// arbitrary command. No user application, provider, or unisolated association.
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

export function createLaunchFixture(root, repo) {
  root = realpathSync(root);
  assert.equal(repo, path.join(root, "home", "FixtureCheckout"));
  exactPath(repo);
  assert.equal(process.env.GIT_ALLOW_PROTOCOL, "file");
  const base = path.join(root, "native-launch-fixture");
  assert.equal(existsSync(base), false);
  mkdirSync(base, { mode: 0o700 });
  const result = {};
  for (const mode of ["Editor", "Terminal", "Explorer"]) {
    const program = path.join(base, "Fixture" + mode),
      receipt = path.join(base, mode + ".json");
    const py =
      "#!/usr/bin/python3\nimport json,os,sys\nwith open(" +
      JSON.stringify(receipt) +
      ",'x') as out: json.dump({'argv':sys.argv[1:],'cwd':os.getcwd()},out)\n";
    writeFileSync(program, py, { flag: "wx", mode: 0o700 });
    exactPath(program, false);
    result[mode] = { program, receipt };
  }
  return result;
}
export function validLaunchReceipt(mode, value, repo) {
  if (!value || !Array.isArray(value.argv) || typeof value.cwd !== "string")
    return false;
  return mode === "Terminal"
    ? JSON.stringify(value.argv) ===
        JSON.stringify(["--fixture-target", repo]) && value.cwd === repo
    : ["Editor", "Explorer"].includes(mode) &&
        JSON.stringify(value.argv) === JSON.stringify([repo]);
}
export async function testNativeRepoExternalActions({
  api,
  dom,
  until,
  repo,
  out,
  record,
}) {
  assertSupplementalIsolation();
  const root = realpathSync(process.env.GE_NATIVE_DIR),
    bin = realpathSync(process.env.GE_NATIVE_BIN);
  const f = createLaunchFixture(root, repo),
    before = fixtureSnapshot(repo, "e2e-file.txt");
  const guard = () =>
    assert.deepEqual(fixtureSnapshot(repo, "e2e-file.txt"), before);
  const native = createNativeClick({
    api,
    dom,
    until,
    guard,
    label: "native external launch",
  });
  const css = (x) => native("css selector", x);
  const option = (x) =>
    native(
      "xpath",
      "//*[@data-slot='select-item' and (normalize-space(.)=" +
        JSON.stringify(x) +
        " or normalize-space(.)=" +
        JSON.stringify(x.replaceAll("…", "...")) +
        ")]",
    );
  const text = (x) =>
    native("xpath", "//button[normalize-space(.)=" + JSON.stringify(x) + "]");
  const item = (x) =>
    native(
      "xpath",
      "//*[@data-slot='dropdown-menu-item' and translate(normalize-space(.),' ','')=" +
        JSON.stringify(x.replaceAll(" ", "")) +
        "]",
    );
  const profile = safeProfile(
    root,
    await api("POST", "/execute/async", {
      script:
        "const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",
      args: [],
    }),
  );
  const settings = () =>
    JSON.parse(readFileSync(path.join(profile, "settings.json"), "utf8"))
      .settings;
  const xd = (...args) => {
    const r = spawnSync("xdotool", args, { encoding: "utf8", timeout: 10000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const key = async (chord) => {
    guard();
    const p = fixtureProcesses({ root, bin });
    assert.equal(p.length, 1);
    assert.equal(await dom("return document.hasFocus()"), true);
    assert.equal(xd("getwindowpid", xd("getactivewindow")), p[0].pid);
    xd("key", "--clearmodifiers", chord);
  };
  const field = async (selector, value) => {
    const id = await css(selector);
    await api("POST", "/element/" + id + "/value", {
      text: value,
      value: [...value],
    });
    await until(
      () =>
        dom(
          "return document.querySelector(" +
            JSON.stringify(selector) +
            ")?.value===" +
            JSON.stringify(value),
        ),
      "actual configured program input",
    );
  };
  await key("ctrl+comma");
  await until(
    () =>
      dom(
        "return document.querySelector('[data-work-tab=settings]')?.getAttribute('aria-selected')==='true'",
      ),
    "actual Settings",
  );
  await css(
    'nav[aria-label="Settings sections"] button[data-rail-item="editor"]',
  );
  await css("#editor-select");
  await option("Custom…");
  await field("#external-editor", f.Editor.program);
  await text("Save changes");
  await until(
    () => settings().externalEditor === f.Editor.program,
    "exact editor configuration persisted",
  );
  await css(
    'nav[aria-label="Settings sections"] button[data-rail-item="terminal"]',
  );
  await css("#terminal-select");
  await option("Custom command…");
  const command = '"' + f.Terminal.program + '" --fixture-target "{path}"';
  await field("#custom-terminal-command", command);
  await text("Save changes");
  await until(
    () =>
      settings().terminal === "custom-command" &&
      settings().terminalCommand === command,
    "exact terminal command persisted",
  );
  await key("ctrl+t");
  await until(
    () =>
      dom(
        "return document.querySelector('[data-work-tab=repositories]')?.getAttribute('aria-selected')==='true'",
      ),
    "actual Repositories",
  );
  const action =
    "[data-repo-path=" +
    JSON.stringify(repo) +
    '] button[aria-label="Actions for FixtureCheckout"]';
  const run = async (mode, label) => {
    assert.equal(
      existsSync(f[mode].receipt),
      false,
      "unique external receipt before click",
    );
    await css(action);
    await item(label);
    await until(
      () => {
        if (!existsSync(f[mode].receipt)) return false;
        try {
          return JSON.parse(readFileSync(f[mode].receipt, "utf8"));
        } catch (e) {
          if (e instanceof SyntaxError) return false;
          throw e;
        }
      },
      "actual spawned synthetic " + mode + " receipt",
    );
    const value = JSON.parse(readFileSync(f[mode].receipt, "utf8"));
    assert.equal(
      validLaunchReceipt(mode, value, repo),
      true,
      "wrong launched target",
    );
    guard();
    return value;
  };
  const editor = await run("Editor", "Open in FixtureEditor"),
    terminal = await run("Terminal", "Open in terminal");
  writeFileSync(
    path.join(out, "native-repository-launch-receipts.json"),
    JSON.stringify({ editor, terminal }, null, 2) + "\n",
  );
  record(
    "GE-REP-006",
    "actual native repository menu launches configured private synthetic editor with exact selected checkout argument and terminal with exact argv/cwd",
    {
      editor,
      terminal,
      syntheticExternalHandlers: true,
      noRealIdeOrTerminalClaim: true,
    },
  );
  // Private default handler (MIME association inside isolated XDG only).
  const data = path.join(root, "data"),
    config = path.join(root, "config");
  assert.equal(process.env.XDG_DATA_HOME, data);
  assert.equal(process.env.XDG_CONFIG_HOME, config);
  const applications = path.join(data, "applications");
  mkdirSync(applications, { recursive: true });
  exactPath(applications);
  const desktop = path.join(applications, "fixture-explorer.desktop"),
    associations = path.join(config, "mimeapps.list");
  assert.equal(existsSync(desktop), false);
  assert.equal(
    existsSync(associations),
    false,
    "refuse replacing prior private MIME config",
  );
  writeFileSync(
    desktop,
    "[Desktop Entry]\nType=Application\nName=FixtureExplorer\nExec=" +
      f.Explorer.program +
      " %f\nMimeType=inode/directory;\nTerminal=false\nNoDisplay=true\n",
    { flag: "wx", mode: 0o600 },
  );
  writeFileSync(
    associations,
    "[Default Applications]\ninode/directory=fixture-explorer.desktop;\n",
    { flag: "wx", mode: 0o600 },
  );
  const mime = spawnSync("gio", ["mime", "inode/directory"], {
    encoding: "utf8",
    timeout: 10000,
  });
  assert.equal(mime.status, 0, mime.stderr);
  assert.match(mime.stdout, /Default application.*fixture-explorer\.desktop/);
  const explorer = await run("Explorer", "Show in Explorer");
  record(
    "GE-REP-006",
    "actual native Show in Explorer dispatches exact repository directory to isolated OS MIME handler",
    { explorer, syntheticExternalHandler: true },
  );
}
