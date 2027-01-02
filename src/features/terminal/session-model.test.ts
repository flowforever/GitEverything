import { expect, test } from "vitest";
import {
  addShell,
  beginShellClose,
  closeFailed,
  EMPTY_TERMINAL_WORKSPACE,
  finishShellClose,
  MAX_TERMINALS,
  renameShell,
  reorderShell,
  selectShell,
  shellExited,
  shellFailed,
  shellOpened,
  splitShell,
} from "./session-model";

const assert = { equal: (a: unknown, b: unknown) => expect(a).toBe(b) };
const empty = EMPTY_TERMINAL_WORKSPACE;
test("explicit shells independent, no initial shell", () => {
  assert.equal(empty.sessions.length, 0);
  let w = addShell(empty, "a", "default");
  w = addShell(w, "b", "bash");
  assert.equal(w.selected, "b");
  assert.equal(w.sessions.length, 2);
  assert.equal(selectShell(w, "a").selected, "a");
  assert.equal(w.sessions[0].phase, "opening");
});
test("cap, duplicate keys, stale selection", () => {
  let w = empty;
  for (let i = 0; i < MAX_TERMINALS; i++) w = addShell(w, String(i), "default");
  assert.equal(addShell(w, "x", "default"), w);
  assert.equal(addShell(w, "0", "default"), w);
  assert.equal(selectShell(w, "foreign"), w);
});
test("close confirmation and readback before removal", () => {
  let w = shellOpened(addShell(empty, "a", "default"), "a", "native1");
  assert.equal(beginShellClose(w, "a", false).sessions[0].phase, "running");
  assert.equal(finishShellClose(w, "a"), w);
  w = beginShellClose(w, "a", true);
  assert.equal(w.sessions[0].phase, "closing");
  w = shellExited(w, "a", 0);
  assert.equal(w.sessions[0].phase, "closing");
  assert.equal(finishShellClose(w, "a").sessions.length, 0);
});
test("early exit before spawn receipt is not revived", () => {
  let w = addShell(empty, "a", "default");
  w = shellExited(w, "a", 0);
  w = shellOpened(w, "a", "native1");
  assert.equal(w.sessions[0].phase, "exited");
  assert.equal(w.sessions[0].nativeId, "native1");
  assert.equal(w.sessions[0].exitCode, 0);
});
test("split swaps active, reorder preserves identity", () => {
  let w = addShell(addShell(empty, "a", "default"), "b", "bash");
  w = splitShell(w, "a");
  assert.equal(w.split, "a");
  w = selectShell(w, "a");
  assert.equal(w.selected, "a");
  assert.equal(w.split, "b");
  w = reorderShell(w, "a", 1);
  assert.equal(w.sessions[1].key, "a");
  w = beginShellClose(w, "a", true);
  w = finishShellClose(w, "a");
  assert.equal(w.selected, "b");
  assert.equal(w.split, null);
});
test("rename requires bounded plain text; stale native ID rejected", () => {
  let w = addShell(empty, "a", "default");
  assert.equal(renameShell(w, "a", " ").sessions[0].title, "Shell");
  w = renameShell(w, "a", " Build ");
  assert.equal(w.sessions[0].title, "Build");
  assert.equal(renameShell(w, "a", "bad\nname"), w);
  w = addShell(w, "b", "bash");
  w = shellOpened(w, "a", "id1");
  w = shellOpened(w, "b", "id1");
  assert.equal(w.sessions[1].phase, "opening");
});
test("failed shell can be closed but failed close retains it", () => {
  let w = shellFailed(addShell(empty, "a", "default"), "a", "spawn error");
  assert.equal(w.sessions[0].phase, "failed");
  w = beginShellClose(w, "a", false);
  w = closeFailed(w, "a", "close failure");
  assert.equal(w.sessions[0].phase, "failed");
  assert.equal(w.sessions[0].error, "close failure");
});
