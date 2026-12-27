import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  assertExactIsolatedProfile,
  decodeScreenshot,
  layoutReady,
  normalizeFixturePath,
  paletteReady,
  zoomReady,
} from "./e2e-native-app-preferences-winmac.mjs";

test("native profile guard requires exact contained real path", () => {
  const scratch = mkdtempSync(path.join(os.tmpdir(), "ge-winmac-"));
  try {
    const root = path.join(scratch, "fixture"),
      profile = path.join(root, "profile"),
      outside = path.join(scratch, "outside"),
      other = path.join(root, "other");
    mkdirSync(profile, { recursive: true });
    mkdirSync(outside);
    mkdirSync(other);
    assert.equal(
      assertExactIsolatedProfile(root, profile, profile),
      realpathSync(profile),
    );
    assert.throws(() => assertExactIsolatedProfile(root, profile, outside));
    assert.throws(() => assertExactIsolatedProfile(root, profile, other));
    assert.throws(() => assertExactIsolatedProfile(root, other, other));
    if (process.platform !== "win32") {
      rmSync(profile, { recursive: true });
      symlinkSync(outside, profile);
      assert.throws(() => assertExactIsolatedProfile(root, profile, profile));
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
test("Windows path normalization matches product identity without lowercasing macOS POSIX path", () => {
  assert.equal(
    normalizeFixturePath("C:\\Temp\\FixtureCheckout\\", "win32"),
    "c:/temp/fixturecheckout",
  );
  assert.equal(
    normalizeFixturePath("/private/FixtureCheckout/", "darwin"),
    "/private/FixtureCheckout",
  );
});
test("palette refuses wrong document/element focus, duplicates, wrong value and incomplete native selection", () => {
  const value = "open settings",
    x = {
      visibleInputs: 1,
      focused: true,
      documentFocused: true,
      value,
      start: 0,
      end: value.length,
    };
  assert.equal(paletteReady(x, value, true), true);
  for (const update of [
    { visibleInputs: 0 },
    { visibleInputs: 2 },
    { focused: false },
    { documentFocused: false },
    { value: "other" },
    { start: 1 },
    { end: 0 },
  ])
    assert.equal(paletteReady({ ...x, ...update }, value, true), false);
});
test("layout mirror must agree with actual visible toggle", () => {
  for (const [mode, vertical, railCollapsed] of [
    ["horizontal", false, false],
    ["vertical", true, false],
    ["compact", true, true],
  ]) {
    const x = { count: 1, mode, stored: { vertical, railCollapsed } };
    assert.equal(layoutReady(x, mode), true);
    assert.equal(layoutReady({ ...x, count: 2 }, mode), false);
    assert.equal(
      layoutReady(
        { ...x, stored: { vertical: !vertical, railCollapsed } },
        mode,
      ),
      false,
    );
    assert.equal(
      layoutReady(
        { ...x, stored: { vertical, railCollapsed: !railCollapsed } },
        mode,
      ),
      false,
    );
    assert.equal(layoutReady({ ...x, stored: null }, mode), false);
  }
});
test("zoom proof requires actual stepper labels/live status/disk persisted value AND viewport growth when specified", () => {
  const x = {
    groups: 1,
    status: "Zoom 90%",
    outLabel: "Zoom out",
    inLabel: "Zoom in",
    resetLabel: "Reset zoom",
    width: 1100,
    height: 800,
  };
  assert.equal(zoomReady(x, 0.9, 0.9, 1000), true);
  assert.equal(zoomReady(x, 0.9, 1, 1000), false);
  assert.equal(zoomReady(x, 0.9, 0.9, 1100), false);
  for (const change of [
    { groups: 2 },
    { status: "Zoom 100%" },
    { outLabel: "" },
    { inLabel: "" },
    { resetLabel: "" },
    { width: 999 },
  ])
    assert.equal(zoomReady({ ...x, ...change }, 0.9, 0.9, 1000), false);
});
test("screenshot validator rejects invalid PNG signatures, tiny dimensions and missing payload", () => {
  assert.throws(() => decodeScreenshot(null));
  assert.throws(() => decodeScreenshot("deadbeef"));
  const png = Buffer.alloc(2000);
  Buffer.from("89504e470d0a1a0a", "hex").copy(png);
  png.write("IHDR", 12);
  png.writeUInt32BE(320, 16);
  png.writeUInt32BE(240, 20);
  // Unit test only validates header; production evidence is actual embedded native driver output.
  assert.deepEqual(decodeScreenshot(png.toString("base64")), png);
  png.writeUInt32BE(239, 20);
  assert.throws(() => decodeScreenshot(png.toString("base64")));
});
