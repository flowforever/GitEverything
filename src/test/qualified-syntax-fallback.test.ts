import { DiffFile } from "@git-diff-view/core";
import { expect, it, vi } from "vitest";
import { qualifiedPairRows } from "@/features/diff/viewport-qualification";

it("keeps the verified vendor syntax renderer when a decoration cannot survive the held row model", () => {
  const repoPath = "/fixture",
    path = "file.js",
    oldRevision = "a".repeat(40),
    newRevision = "b".repeat(40);
  const old = "const a = 1;\nfirst\nold\nlast\ntail\n",
    next = "const a = 2;\nfirst\nnew\nlast\ntail\n";
  const patch =
    "diff --git a/file.js b/file.js\n--- a/file.js\n+++ b/file.js\n@@ -1,4 +1,4 @@\n-const a = 1;\n+const a = 2;\n first\n-old\n+new\n last\n";
  const file = DiffFile.createInstance({
    oldFile: { fileName: path, fileLang: "javascript", content: old },
    newFile: { fileName: path, fileLang: "javascript", content: next },
    hunks: [patch],
  });
  file.initRaw();
  file.initSyntax();
  file.buildSplitDiffLines();
  file.buildUnifiedDiffLines();
  file.onAllExpand("unified");
  const input = {
    qualification: {
      repoPath,
      path,
      oldPath: path,
      oldRevision,
      newRevision,
      generation: 1,
    },
    file,
    patch,
    content: { old, new: next },
    sources: {
      old: {
        repoPath,
        path,
        revision: oldRevision,
        source: "commit" as const,
        text: old,
      },
      new: {
        repoPath,
        path,
        revision: newRevision,
        source: "commit" as const,
        text: next,
      },
    },
    mode: "unified" as const,
    wrap: true,
    full: true,
    eligible: true,
  };
  const allowed = qualifiedPairRows(input)!;
  expect(allowed.syntax(allowed.resolve("new", 1)!)).toBeTruthy();
  const original = file.getNewSyntaxLine.bind(file);
  vi.spyOn(file, "getNewSyntaxLine").mockImplementation((line) => {
    const syntax = original(line);
    if (line !== 1 || !syntax?.nodeList?.length) return syntax;
    return {
      ...syntax,
      nodeList: syntax.nodeList.map((item) => ({
        ...item,
        wrapper: {
          ...item.wrapper,
          properties: { ...item.wrapper?.properties, style: "font-size:19px" },
        },
      })),
    } as typeof syntax;
  });
  expect(qualifiedPairRows(input)).toBeNull();
});
