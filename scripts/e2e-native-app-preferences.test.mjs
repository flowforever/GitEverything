import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  assertFixtureProfile,
  decodeNativeScreenshot,
  layoutMatches,
  paletteMatches,
} from "./e2e-native-app-preferences.mjs";

test("profile validation requires actual contained directory and refuses symlink escape", () => {
  const scratch = mkdtempSync(path.join(os.tmpdir(), "ge-native-app-unit-"));
  try {
    const root = path.join(scratch, "fixture"),
      inside = path.join(root, "data"),
      outside = path.join(scratch, "outside");
    mkdirSync(inside, { recursive: true });
    mkdirSync(outside);
    assert.equal(assertFixtureProfile(root, inside), inside);
    assert.throws(() => assertFixtureProfile(root, root));
    assert.throws(() => assertFixtureProfile(root, outside));
    if (process.platform !== "win32") {
      const link = path.join(root, "escape");
      symlinkSync(outside, link);
      assert.throws(() => assertFixtureProfile(root, link));
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
test("layout admission requires one visible toggle and agreeing persistent state", () => {
  for (const [mode, vertical, railCollapsed] of [
    ["horizontal", false, false],
    ["vertical", true, false],
    ["compact", true, true],
  ]) {
    const exact = {
      visibleToggles: 1,
      mode,
      layout: { vertical, railCollapsed },
    };
    assert.equal(layoutMatches(exact, mode), true);
    assert.equal(layoutMatches({ ...exact, visibleToggles: 2 }, mode), false);
    assert.equal(layoutMatches({ ...exact, layout: null }, mode), false);
    assert.equal(
      layoutMatches(
        { ...exact, layout: { vertical: !vertical, railCollapsed } },
        mode,
      ),
      false,
    );
    assert.equal(
      layoutMatches(
        { ...exact, layout: { vertical, railCollapsed: !railCollapsed } },
        mode,
      ),
      false,
    );
  }
});
test("palette needs exact native document focus, unique input and query", () => {
  const exact = {
    visibleInputs: 1,
    documentFocused: true,
    focused: true,
    value: "open settings",
  };
  assert.equal(paletteMatches(exact, exact.value), true);
  for (const changed of [
    { focused: false },
    { documentFocused: false },
    { visibleInputs: 0 },
    { visibleInputs: 2 },
    { value: "open setting" },
  ])
    assert.equal(paletteMatches({ ...exact, ...changed }, exact.value), false);
});
test("screenshots refuse missing, malformed, and tiny blobs", () => {
  assert.throws(() => decodeNativeScreenshot(null));
  assert.throws(() =>
    decodeNativeScreenshot(Buffer.alloc(200).toString("base64")),
  );
  const header = Buffer.alloc(200);
  Buffer.from("89504e470d0a1a0a", "hex").copy(header);
  header.write("IHDR", 12);
  header.writeUInt32BE(320, 16);
  header.writeUInt32BE(240, 20);
  // Header check only; actual runner obtains binary evidence via native WebDriver.
  assert.deepEqual(decodeNativeScreenshot(header.toString("base64")), header);
  header.writeUInt32BE(319, 16);
  assert.throws(() => decodeNativeScreenshot(header.toString("base64")));
});
