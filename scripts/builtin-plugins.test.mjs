import assert from "node:assert/strict";
import test from "node:test";
import {
  BUILTIN_CONTRIBUTIONS,
  builtinEnabled,
  builtinEntries,
} from "../src/lib/extensions/builtin-contract.ts";

const rows = () =>
  Object.entries(BUILTIN_CONTRIBUTIONS).map(([id, capabilities]) => ({
    id,
    displayName: id,
    version: "0.15.1",
    digest: "a".repeat(64),
    source: "builtin",
    builtIn: true,
    enabled: true,
    epoch: 2,
    capabilities,
  }));
test("built-in entries independently enable navigation and repository tasks", () => {
  const state = rows();
  assert.equal(builtinEntries(state)?.length, 15);
  state[0].enabled = false;
  assert.equal(builtinEnabled(state, "ge.code-navigation.typescript"), false);
  assert.equal(builtinEnabled(state, "ge.repo-tasks"), true);
  assert.equal(builtinEnabled(state, "ge.project.node"), true);
});
test("missing, foreign, duplicate or inconsistent compiled rows fail closed", () => {
  const altered = (change) =>
    rows().map((row, index) => (index === 0 ? { ...row, ...change } : row));
  for (const input of [
    undefined,
    [],
    [rows()[0]],
    [rows()[0], rows()[0]],
    altered({ id: "external.navigation" }),
    altered({ source: "local-directory" }),
    altered({ builtIn: false }),
    altered({ digest: "invalid" }),
    altered({ capabilities: ["process.launch"] }),
    altered({ epoch: 1 }),
    altered({ enabled: "true" }),
  ]) {
    assert.equal(builtinEntries(input), null);
    assert.equal(builtinEnabled(input, "ge.repo-tasks"), false);
  }
});
test("decoded descriptor copies cannot mutate the host contract", () => {
  const state = rows();
  const actual = builtinEntries(state);
  actual[0].capabilities.push("process.launch");
  assert.equal(builtinEntries(rows()).length, 15);
  assert.equal(
    BUILTIN_CONTRIBUTIONS["ge.code-navigation.typescript"].length,
    3,
  );
});

test("each language built-in toggles independent preference without granting execution", () => {
  const ids = Object.keys(BUILTIN_CONTRIBUTIONS).filter((id) =>
    id.startsWith("ge.project."),
  );
  assert.equal(ids.length, 12);
  for (const id of ids) {
    const state = rows().map((row) => ({ ...row, enabled: row.id !== id }));
    assert.equal(builtinEnabled(state, id), false);
    assert.ok(
      ids
        .filter((other) => other !== id)
        .every((other) => builtinEnabled(state, other)),
    );
  }
});

test("Terminal preference is independently revocable and carries no guest command capability", () => {
  const state = rows().map((row) => ({
    ...row,
    enabled: row.id !== "ge.repo-terminal",
  }));
  assert.equal(builtinEnabled(state, "ge.repo-terminal"), false);
  assert.equal(builtinEnabled(state, "ge.repo-tasks"), true);
  assert.deepEqual(BUILTIN_CONTRIBUTIONS["ge.repo-terminal"], [
    "repo.terminal.interactive",
  ]);
  assert.equal(
    builtinEntries(rows().filter((row) => row.id !== "ge.repo-terminal")),
    null,
  );
});
