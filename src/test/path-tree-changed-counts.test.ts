import { describe, expect, it } from "vitest";
import { changedAncestorCounts } from "@/lib/path-tree";

describe("changed ancestor counts", () => {
  it("counts unique paths recursively, not source-only or unrelated prefix paths", () => {
    const counts = changedAncestorCounts([
      "src/a.ts",
      "src/deep/b.ts",
      "src/deep/b.ts",
      "src-old/a.ts",
      "src/space here/c.ts",
      "README.md",
      "literal\\name.ts",
    ]);
    expect(Object.fromEntries(counts)).toEqual({
      src: 3,
      "src/deep": 1,
      "src-old": 1,
      "src/space here": 1,
    });
  });
});
