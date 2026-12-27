import assert from "node:assert/strict";
import test from "node:test";
import { exactLibraryMemory } from "./e2e-native-repo-layout-restart.mjs";

test("exact native restored library memory rejects wrong visible layout, store, hidden rows and nonselected repo tab", () => {
  const good = {
    layout: "list",
    stored: { layout: "list", collapsedFolders: ["folder"] },
    rows: 0,
    expand: true,
    repoSelected: true,
  };
  assert.equal(exactLibraryMemory(good, "list", 1), true);
  for (const bad of [
    { ...good, layout: "grid" },
    { ...good, stored: { layout: "grid", collapsedFolders: ["folder"] } },
    { ...good, rows: 1 },
    { ...good, expand: false },
    { ...good, repoSelected: false },
  ])
    assert.equal(exactLibraryMemory(bad, "list", 1), false);
});
