import assert from "node:assert/strict";
import test from "node:test";
import { exactPaths, validFilterGeometry } from "./e2e-native-repo-library.mjs";

test("repository library exact path identities reject duplicates, missing and unrelated paths", () => {
  assert.equal(
    exactPaths(["/fixture/b", "/fixture/a"], ["/fixture/a", "/fixture/b"]),
    true,
  );
  for (const rows of [
    ["/fixture/a", "/fixture/a"],
    ["/fixture/a"],
    ["/fixture/a", "/fixture/B"],
    ["/outside"],
    null,
  ])
    assert.equal(exactPaths(rows, ["/fixture/a", "/fixture/b"]), false);
});
test("native filter geometry requires independent visible input and hidden hint with bounded rect movement", () => {
  const before = { rect: [10, 20, 400, 32] };
  assert.equal(
    validFilterGeometry(before, {
      rect: [11, 20, 400, 32],
      hintHidden: true,
      visibleInputs: 1,
    }),
    true,
  );
  for (const after of [
    { rect: [20, 20, 400, 32], hintHidden: true, visibleInputs: 1 },
    { rect: [10, 20, 400, 32], hintHidden: false, visibleInputs: 1 },
    { rect: [10, 20, 400, 32], hintHidden: true, visibleInputs: 2 },
    { rect: [NaN, 20, 400, 32], hintHidden: true, visibleInputs: 1 },
  ])
    assert.equal(validFilterGeometry(before, after), false);
});
