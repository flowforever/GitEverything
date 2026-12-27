/* Windows-hosted real Common Item Dialog Cancel/refusal/retry, then real
 * file-only Clone. No CLI operation substitutes for any GUI action. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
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
import { promisify } from "node:util";
import { createNativeClick } from "./e2e-native-click.mjs";
import {
  assertNativeCloneIsolation,
  testNativeClone,
} from "./e2e-native-clone.mjs";
import { fixtureSnapshot } from "./e2e-native-git-gap-fixtures.mjs";

const norm = (p) => p.replace(/\\/g, "/").toLowerCase();
const canon = (p) => norm(path.resolve(p));
function exact(p, dir = true) {
  const stat = lstatSync(p);
  assert.ok(
    !stat.isSymbolicLink() && (dir ? stat.isDirectory() : stat.isFile()),
  );
  assert.equal(canon(realpathSync(p)), canon(p));
}
export function assertPickerCloneIsolation(env = process.env) {
  const root = assertNativeCloneIsolation(env);
  assert.equal(env.RUNNER_OS, "Windows");
  assert.equal(env.GIT_CONFIG_NOSYSTEM, "1");
  assert.equal(env.GIT_TERMINAL_PROMPT, "0");
  assert.equal(env.GCM_INTERACTIVE, "never");
  assert.equal(env.GH_PROMPT_DISABLED, "1");
  assert.equal(env.GH_NO_UPDATE_NOTIFIER, "1");
  assert.equal(env.GH_NO_EXTENSION_UPDATE_NOTIFIER, "1");
  assert.equal(env.GLAB_CHECK_UPDATE, "false");
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_CONFIG",
    "GIT_CONFIG_PARAMETERS",
    "GIT_CONFIG_COUNT",
    "GH_DEBUG",
    "GH_REPO",
    "GITLAB_HOST",
    "GL_HOST",
    "GITLAB_ACCESS_TOKEN",
    "GLAB_ACCESS_TOKEN",
    "GITHUB_PAT",
  ])
    assert.ok(!env[key], "Unexpected credential or Git override: " + key);
  exact(env.GIT_CONFIG_GLOBAL, false);
  assert.equal(
    canon(env.GIT_CONFIG_GLOBAL),
    canon(path.join(root, "gitconfig")),
  );
  assert.equal(readFileSync(env.GIT_CONFIG_GLOBAL, "utf8"), "");
  exact(env.GLAB_CONFIG_DIR);
  assert.equal(
    canon(env.GLAB_CONFIG_DIR),
    canon(path.join(root, "glab-config")),
  );
  assert.deepEqual(readdirSync(env.GLAB_CONFIG_DIR), []);
  assert.equal(env.HTTP_PROXY, "http://127.0.0.1:1");
  assert.equal(env.HTTPS_PROXY, env.HTTP_PROXY);
  assert.equal(env.ALL_PROXY, env.HTTP_PROXY);
  assert.equal(env.NO_PROXY, "127.0.0.1,localhost");
  return root;
}

export async function runWindowsPickerClone({
  api,
  dom,
  until,
  repo,
  out,
  record,
}) {
  assert.equal(process.platform, "win32");
  const root = assertPickerCloneIsolation();
  assert.equal(canon(repo), canon(path.join(root, "home", "FixtureCheckout")));
  const home = path.dirname(repo),
    invalid = path.join(home, "FixtureNonRepository");
  for (const dir of [home, repo, path.join(repo, ".git")]) exact(dir);
  assert.ok(!existsSync(invalid));
  mkdirSync(invalid);
  const sentinel = path.join(invalid, "sentinel.txt"),
    content = "protected non-repository fixture\n";
  writeFileSync(sentinel, content);
  const before = fixtureSnapshot(repo, "e2e-file.txt");
  const guard = () => {
    assertPickerCloneIsolation();
    for (const dir of [home, repo, path.join(repo, ".git"), invalid])
      exact(dir);
    exact(sentinel, false);
    assert.deepEqual(readdirSync(invalid), ["sentinel.txt"]);
    assert.equal(readFileSync(sentinel, "utf8"), content);
    assert.deepEqual(fixtureSnapshot(repo, "e2e-file.txt"), before);
  };
  const click = createNativeClick({
    api,
    dom,
    until,
    guard,
    label: "Windows picker refusal",
  });
  const tabId = JSON.stringify(["repository", norm(repo)]);
  const tab = "[data-work-tab=" + JSON.stringify(tabId) + "]";
  const tabs = () =>
    dom(
      "return [...document.querySelectorAll('[data-work-tab][role=tab]')].map(n=>n.getAttribute('data-work-tab'))",
    );
  const rows = () =>
    dom(
      "return [...document.querySelectorAll('[data-repo-path]')].filter(n=>n.getClientRects().length>0).map(n=>n.getAttribute('data-repo-path'))",
    );
  await click("css selector", '[data-work-tab="repositories"]');
  await until(
    async () =>
      JSON.stringify((await rows()).map(canon)) ===
      JSON.stringify([canon(repo)]),
    "exact repo before native refusal",
  );
  const priorTabs = await tabs(),
    priorRows = await rows();
  assert.ok(priorTabs.includes(tabId));
  const shot = async (mode) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    );
    writeFileSync(path.join(out, "windows-picker-" + mode + "-after.png"), png);
    writeFileSync(
      path.join(out, "windows-picker-" + mode + "-after.json"),
      JSON.stringify(
        {
          mode,
          priorTabs,
          priorRows,
          tabs: await tabs(),
          rows: await rows(),
          before,
          after: fixtureSnapshot(repo, "e2e-file.txt"),
        },
        null,
        2,
      ) + "\n",
    );
  };
  for (const mode of ["cancel", "invalid", "valid"]) {
    guard();
    const opening = click(
      "xpath",
      "//button[normalize-space(.)='Open repository']",
    );
    opening.catch(() => {});
    const result = await promisify(execFile)(
      "powershell.exe",
      [
        "-NoProfile",
        "-STA",
        "-NonInteractive",
        "-File",
        "scripts/e2e-native-picker-windows.ps1",
      ],
      {
        encoding: "utf8",
        timeout: 60000,
        env: { ...process.env, GE_NATIVE_PICKER_GAP_MODE: mode },
      },
    ).then(
      ({ stdout, stderr }) => ({ status: 0, stdout, stderr }),
      (e) => ({
        status: e.code,
        stdout: e.stdout,
        stderr: e.stderr ?? e.message,
      }),
    );
    const log = (result.stdout ?? "") + (result.stderr ?? "");
    writeFileSync(path.join(out, "windows-picker-" + mode + ".log"), log);
    assert.equal(result.status, 0, log);
    assert.match(
      log,
      mode === "cancel"
        ? /Windows native folder picker cancelled exact fixture dialog/
        : /Windows native folder picker accepted exact fixture path/,
    );
    await opening;
    if (mode === "invalid")
      await until(
        () =>
          dom(
            "return [...document.querySelectorAll('[data-sonner-toast]')].some(n=>n.getClientRects().length>0&&n.innerText.replace(/\\\\/g,'/').toLowerCase().includes(" +
              JSON.stringify(norm(invalid) + " is not a git repository.") +
              "))",
          ),
        "actual invalid directory notification",
      );
    guard();
    assert.deepEqual(await tabs(), priorTabs);
    if (mode !== "valid")
      await until(
        async () => JSON.stringify(await rows()) === JSON.stringify(priorRows),
        "exact rows unchanged after " + mode,
      );
    else
      await until(
        () =>
          dom(
            "return document.querySelector(" +
              JSON.stringify(tab) +
              ")?.getAttribute('aria-selected')==='true'",
          ),
        "valid retry selects exact existing repo",
      );
    await shot(mode);
  }
  guard();
  record(
    "GE-REP-001",
    "actual Windows native Common Item Dialog Cancel and invalid directory refusal preserve exact recents/tabs; valid retry opens exact repo",
    {
      repo,
      invalid,
      originalGitUnchanged: true,
      protectedInvalidBytes: true,
      noPhantomRepo: true,
      validRetryExactTab: true,
    },
  );
  await testNativeClone({ api, dom, until, repo, out, record });
  guard();
}
