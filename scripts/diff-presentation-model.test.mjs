import assert from "node:assert/strict";
import test from "node:test";
import {
  blameWindow,
  contextKey,
  diffChangeIndex,
  oppositeChange,
  sourceLines,
} from "../src/features/diff/diff-presentation-model.ts";

test("replacement preserves both side lines and entire opposite change block", () => {
  const x = diffChangeIndex(
    "@@ -11,4 +11,5 @@\n a\n-old1\n-old2\n+new1\n+new2\n+new3\n z\n",
  );
  assert.ok(x);
  assert.deepEqual(
    x.old.get(12).old.map((x) => x.line),
    [12, 13],
  );
  assert.deepEqual(oppositeChange(x.new.get(14), "new"), [
    { line: 12, content: "old1" },
    { line: 13, content: "old2" },
  ]);
  assert.equal(x.oldBoundaries.length, 0);
  assert.equal(x.newBoundaries.length, 0);
});
test("pure deletion and insertion anchor preceding existing line including BOF and EOF", () => {
  const del = diffChangeIndex("@@ -13,1 +12,0 @@\n-old\n");
  assert.ok(del);
  assert.equal(del.newBoundaries[0].newBoundary, 12);
  assert.equal(del.new.size, 0);
  const add = diffChangeIndex("@@ -0,0 +1,2 @@\n+a\n+b\n");
  assert.ok(add);
  assert.equal(add.oldBoundaries[0].oldBoundary, 0);
  assert.equal(add.old.size, 0);
  const interior = diffChangeIndex("@@ -12,3 +12,2 @@\n a\n-old\n b\n");
  assert.equal(interior.newBoundaries[0].newBoundary, 12);
});
test("refuses partial patch or duplicate change line", () => {
  assert.equal(diffChangeIndex("@@ -1,2 +1,2 @@\n-a\n+b\n"), null);
  assert.equal(
    diffChangeIndex("@@ -1 +1 @@\n-a\n+b\n@@ -1 +1 @@\n-c\n+d\n"),
    null,
  );
});
test("context scope does not include file or conflate independent comparisons and worktrees", () => {
  assert.equal(
    contextKey("/repo", "HEAD", ":0"),
    contextKey("/repo", ":0", null),
  );
  assert.notEqual(
    contextKey("/repo", "HEAD", ":0"),
    contextKey("/worktree", "HEAD", ":0"),
  );
  assert.notEqual(contextKey("/repo", "a", "b"), contextKey("/repo", "a", "c"));
  assert.notEqual(
    contextKey("/repo", null, null, "mr:1"),
    contextKey("/repo", null, null, "mr:2"),
  );
  assert.deepEqual(sourceLines("a\n\n"), ["a", ""]);
});

test("blame windows remain bounded and stable while scrolling; CRLF only removes paired terminator", () => {
  const full = Array.from({ length: 400 }, (_, i) => "line " + (i + 1));
  assert.deepEqual(blameWindow([12, 45], full), blameWindow([13, 46], full));
  assert.equal(blameWindow([95, 130], full).length, 200);
  assert.equal(blameWindow([101], full)[0].lineNo, 101);
  assert.deepEqual(sourceLines("a\r\nb\r"), ["a", "b\r"]);
});
