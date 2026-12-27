import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertNativeClipboardFixture,
  clipboardCommand,
} from "./e2e-native-repo-clipboard.mjs";
test("native clipboard command is platform-specific and read/write is explicit", () => {
  assert.deepEqual(clipboardCommand("linux", "read"), [
    "xclip",
    ["-selection", "clipboard", "-o"],
  ]);
  assert.deepEqual(clipboardCommand("darwin", "write"), ["pbcopy", []]);
  assert.match(
    clipboardCommand("win32", "read")[1].at(-1),
    /Get-Clipboard -Raw/,
  );
  assert.match(clipboardCommand("win32", "write")[1].at(-1), /Set-Clipboard/);
  assert.throws(() => clipboardCommand("unknown", "read"));
  assert.throws(() => clipboardCommand("linux", "unknown"));
});
test("native clipboard fixture rejects non-CI or wrong platform before inspecting repository", () => {
  const git = () => {
    throw new Error("must not read Git");
  };
  assert.throws(
    () =>
      assertNativeClipboardFixture({
        env: {},
        platform: "linux",
        repo: "/does-not-exist",
        git,
      }),
    /Only disposable hosted CI/,
  );
  assert.throws(
    () =>
      assertNativeClipboardFixture({
        env: { GITHUB_ACTIONS: "true", RUNNER_OS: "Windows" },
        platform: "linux",
        repo: "/does-not-exist",
        git,
      }),
    /Native platform identity/,
  );
  assert.throws(
    () =>
      assertNativeClipboardFixture({
        env: {
          GITHUB_ACTIONS: "true",
          RUNNER_OS: "Linux",
          GE_NATIVE_DIR: "/tmp/fixture",
        },
        platform: "linux",
        repo: "/does-not-exist",
        git,
      }),
    /Private Xvfb/,
  );
});
