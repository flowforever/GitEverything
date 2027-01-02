import { DiffFile } from "@git-diff-view/core";
import { describe, expect, it } from "vitest";
import {
  createViewportRowAccess,
  type ViewportLayout,
} from "@/features/diff/viewport-row-access";

const scope = {
  comparison: "fixture:repo/42",
  generation: 1,
  path: "file.js",
  oldRevision: "before",
  newRevision: "after",
};
const header = "diff --git a/file.js b/file.js\n--- a/file.js\n+++ b/file.js\n";
const oldSource = "const a = 1;\nfirst\nold\nlast\nTail\n";
const newSource = "const a = 2;\nfirst\nnew1\nnew2\nlast\nTail\n";
const patch =
  header +
  "@@ -1,4 +1,5 @@\n-const a = 1;\n+const a = 2;\n first\n-old\n+new1\n+new2\n last\n";

function build(
  layout: ViewportLayout,
  wrap = false,
  full = true,
  before = oldSource,
  after = newSource,
  diff = patch,
  generation = 1,
) {
  const file = DiffFile.createInstance({
    oldFile: { fileName: "file.js", fileLang: "javascript", content: before },
    newFile: { fileName: "file.js", fileLang: "javascript", content: after },
    hunks: [diff],
  });
  file.initRaw();
  file.initSyntax();
  file.buildSplitDiffLines();
  file.buildUnifiedDiffLines();
  if (full) {
    file.onAllExpand("split");
    file.onAllExpand("unified");
  }
  return createViewportRowAccess({
    file,
    patch: diff,
    oldSource: before,
    newSource: after,
    scope: { ...scope, generation },
    layout,
    wrap,
    full,
  });
}

describe("held authoritative paired viewport row access", () => {
  it.each(["split", "unified"] as const)(
    "preserves every physical line, exact unequal change and cross-viewport copy in %s",
    (layout) => {
      const model = build(layout);
      expect(model.rows.flatMap((row) => row.old?.raw ?? []).join("")).toBe(
        oldSource,
      );
      expect(model.rows.flatMap((row) => row.new?.raw ?? []).join("")).toBe(
        newSource,
      );
      expect(model.resolve("old", 3)?.line).toMatchObject({
        change: "deleted",
        hunk: 0,
        raw: "old\n",
      });
      expect(model.resolve("new", 4)?.line).toMatchObject({
        change: "added",
        hunk: 0,
        raw: "new2\n",
      });
      expect(model.resolve("new", 6)?.line).toMatchObject({
        change: "context",
        raw: "Tail\n",
      });
      expect(
        model.copy(model.resolve("old", 1)!, model.resolve("old", 5)!),
      ).toBe(oldSource);
      expect(
        model.copy(model.resolve("new", 6)!, model.resolve("new", 1)!),
      ).toBe(newSource);
      expect(
        model.copy(model.resolve("new", 1)!, model.resolve("old", 2)!),
      ).toBeNull();
      expect(model.nextChanged(-1, 1)?.line.change).not.toBe("context");
      expect(model.nextChanged(model.rows.length, -1)?.line.hunk).toBe(0);
      expect(model.hunks).toHaveLength(1);
      const selection = model.changedSelection(
        model.resolve("old", 1)!,
        model.resolve("new", 4)!,
        true,
      );
      expect(selection?.map((p) => [p.line.side, p.line.line])).toEqual([
        ["old", 1],
        ["new", 1],
        ["old", 3],
        ["new", 3],
        ["new", 4],
      ]);
    },
  );

  it("matches each vendor search cell in layout order with exact UTF-16 offsets", () => {
    const split = build("split");
    const wrapped = build("split", true);
    const unified = build("unified");
    expect(
      split.find("first", false).matches.map((hit) => hit.receipt.line.side),
    ).toEqual(["old", "new"]);
    expect(
      wrapped.find("first", false).matches.map((hit) => hit.receipt.line.side),
    ).toEqual(["old", "new"]);
    expect(
      unified.find("first", false).matches.map((hit) => hit.receipt.line.side),
    ).toEqual(["new"]);
    expect(
      split
        .find("const", true)
        .matches.map((hit) => [hit.receipt.line.side, hit.from, hit.to]),
    ).toEqual([
      ["old", 0, 5],
      ["new", 0, 5],
    ]);
    expect(unified.find("tail", true).matches).toHaveLength(0);
    expect(unified.find("tail", false).matches).toHaveLength(1);
    expect(unified.find("a = 2;", true).matches[0]).toMatchObject({
      from: 6,
      to: 12,
    });
    const token = unified.syntax(unified.resolve("new", 1)!);
    expect(token?.[0]).toMatchObject({
      from: 0,
      to: 5,
      classes: ["hljs-keyword"],
    });
  });

  it("rejects foreign, stale or fabricated action receipts rather than guessing current source", () => {
    const first = build("split"),
      second = build("split", false, true, oldSource, newSource, patch, 2);
    const a = first.resolve("old", 3)!;
    expect(second.owns(a)).toBe(false);
    expect(second.copy(a, second.resolve("old", 4)!)).toBeNull();
    const valid = second.resolve("old", 3)!;
    expect(second.owns({ ...valid })).toBe(false);
    expect(second.owns(valid)).toBe(true);
    expect(second.changedSelection(a, valid, true)).toBeNull();
    expect(second.resolve("old", 999)).toBeUndefined();
    expect(second.syntax(a)).toBeNull();
  });

  it("preserves exact scoped hunk ownership and rejects unbounded pinned composers", () => {
    const first = build("split"),
      second = build("split", false, true, oldSource, newSource, patch, 2);
    const line = second.resolve("new", 4)!;
    expect(second.hunkFor(line)).toBe(second.hunks[0]);
    expect(second.ownsHunk(first.hunks[0])).toBe(false);
    expect(second.hunkFor(first.resolve("new", 4)!)).toBeUndefined();
    expect(second.pinnedRows([line, line, first.resolve("new", 1)!])).toEqual([
      line.line.row,
    ]);
    expect(() =>
      second.pinnedRows([
        second.resolve("new", 1)!,
        second.resolve("new", 2)!,
        second.resolve("new", 3)!,
      ]),
    ).toThrow("Too many pinned viewport attachment rows");
  });

  it("refuses inconsistent patch preimages and incomplete full-row models", () => {
    expect(() =>
      build(
        "split",
        false,
        true,
        oldSource,
        newSource,
        patch.replace("-old", "+old"),
      ),
    ).toThrow();
    const file = DiffFile.createInstance({
      oldFile: { content: oldSource },
      newFile: { content: newSource },
      hunks: [patch],
    });
    file.initRaw();
    file.buildSplitDiffLines();
    file.buildUnifiedDiffLines();
    expect(() =>
      createViewportRowAccess({
        file,
        patch,
        oldSource,
        newSource,
        scope,
        layout: "split",
        wrap: false,
        full: true,
      }),
    ).toThrow("Incomplete Full File");
    expect(() =>
      createViewportRowAccess({
        file,
        patch,
        oldSource: oldSource + "secret\n",
        newSource,
        scope,
        layout: "split",
        wrap: false,
        full: false,
      }),
    ).toThrow("Different source model");
  });

  it("retains real EOF terminators and does not silently map missing-newline lines", () => {
    const before = "same\nold",
      after = "same\nnew";
    const diff =
      header +
      "@@ -1,2 +1,2 @@\n same\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\n";
    const model = build("unified", false, true, before, after, diff);
    expect(model.resolve("old", 2)?.line.noTrailingNewline).toBe(true);
    expect(model.resolve("new", 2)?.line.raw).toBe("new");
    expect(model.copy(model.resolve("new", 1)!, model.resolve("new", 2)!)).toBe(
      after,
    );
  });

  it("fails closed when vendor expansion shifts physical row identity at a context-free one-line hunk", () => {
    const before = "1 token\n2 token\n3 token\n4 token\n";
    const after = before.replace("1 token", "1 TOKEN");
    const diff = header + "@@ -1 +1 @@\n-1 token\n+1 TOKEN\n";
    expect(() => build("unified", false, true, before, after, diff)).toThrow(
      "Inconsistent vendor physical line",
    );
  });

  it("keeps CRLF bytes in exact copy when the vendor model preserves them", () => {
    const before = "same\r\nold\r\nend\r\n";
    const after = "same\r\nnew\r\nend\r\n";
    const diff = header + "@@ -1,3 +1,3 @@\n same\r\n-old\r\n+new\r\n end\r\n";
    const model = build("split", false, true, before, after, diff);
    expect(model.resolve("new", 2)?.line).toMatchObject({
      raw: "new\r\n",
      text: "new",
    });
    expect(model.copy(model.resolve("new", 1)!, model.resolve("new", 3)!)).toBe(
      after,
    );
  });

  it("keeps source line maps bounded and claims literal cap only after an extra match", () => {
    const size = 10001;
    const lines = Array.from({ length: size }, (_, i) => `${i + 1} token\n`);
    const before = lines.join(""),
      after = before.replace("1 token", "1 TOKEN");
    const diff =
      header +
      "@@ -1,4 +1,4 @@\n-1 token\n+1 TOKEN\n 2 token\n 3 token\n 4 token\n";
    const model = build("unified", false, true, before, after, diff);
    expect(model.resolve("new", size)?.line.raw).toBe("10001 token\n");
    expect(model.find("token", false)).toMatchObject({ capped: true });
    expect(model.find("token", false).matches).toHaveLength(10000);
  });
});
