import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { assertPickerCloneIsolation } from "./e2e-native-windows-picker-clone.mjs";

test("picker+clone permit only fresh scoped configs and file-only Git, never inherited tokens or broad proxy exceptions", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-windows-picker-"));
  try {
    const config = path.join(root, "gitconfig"),
      gh = path.join(root, "gh-config"),
      glab = path.join(root, "glab-config");
    mkdirSync(gh);
    mkdirSync(glab);
    writeFileSync(config, "");
    const env = {
      GE_NATIVE_DIR: root,
      GH_CONFIG_DIR: gh,
      GLAB_CONFIG_DIR: glab,
      GITHUB_ACTIONS: "true",
      RUNNER_OS: "Windows",
      GIT_ALLOW_PROTOCOL: "file",
      GIT_CONFIG_GLOBAL: config,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0",
      GCM_INTERACTIVE: "never",
      GH_PROMPT_DISABLED: "1",
      GH_NO_UPDATE_NOTIFIER: "1",
      GH_NO_EXTENSION_UPDATE_NOTIFIER: "1",
      GLAB_CHECK_UPDATE: "false",
      HTTP_PROXY: "http://127.0.0.1:1",
      HTTPS_PROXY: "http://127.0.0.1:1",
      ALL_PROXY: "http://127.0.0.1:1",
      NO_PROXY: "127.0.0.1,localhost",
    };
    assert.equal(assertPickerCloneIsolation(env), root);
    for (const [k, v] of [
      ["GIT_ALLOW_PROTOCOL", "https"],
      ["GIT_CONFIG_COUNT", "1"],
      ["GH_TOKEN", "synthetic"],
      ["GITLAB_ACCESS_TOKEN", "synthetic"],
      ["NO_PROXY", "*"],
      ["HTTPS_PROXY", "http://example.invalid"],
      ["GIT_CONFIG_GLOBAL", path.join(root, "missing")],
      ["GLAB_CONFIG_DIR", gh],
      ["GCM_INTERACTIVE", "always"],
    ])
      assert.throws(() => assertPickerCloneIsolation({ ...env, [k]: v }), k);
    writeFileSync(path.join(gh, "hosts.yml"), "synthetic");
    assert.throws(() => assertPickerCloneIsolation(env));
    rmSync(path.join(gh, "hosts.yml"));
    writeFileSync(path.join(glab, "config.yml"), "synthetic");
    assert.throws(() => assertPickerCloneIsolation(env));
    rmSync(path.join(glab, "config.yml"));
    writeFileSync(config, "[credential]\nhelper=store\n");
    assert.throws(() => assertPickerCloneIsolation(env));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("native Cancel is bound to the same fixture process and only exact visible IDCANCEL button", () => {
  const source = readFileSync(
    new URL("./e2e-native-picker-windows.ps1", import.meta.url),
    "utf8",
  );
  assert.match(source, /IsExactChild\(dialog,button,pid,2,"Button","Cancel"\)/);
  assert.match(source, /Get-ExactControl \$picker 2 'Button' 'Cancel'/);
  assert.match(
    source,
    /CancelFolder\(\$picker.Handle,\$cancel,\[uint32\]\$fixturePid\)/,
  );
  assert.match(source, /Fixture process executable differs/);
  assert.match(source, /protected non-repository fixture/);
  assert.match(
    source,
    /IsWindow\(\$picker.Handle\).*IsWindowVisible\(\$picker.Handle\)/,
  );
});
