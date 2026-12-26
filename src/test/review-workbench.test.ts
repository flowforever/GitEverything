import { describe, expect, it } from "vitest";
import {
  currentReviewAnchor,
  expectedReviewRefs,
  hasPatchAnchor,
  parseReviewFindings,
  readSavedReviewPrompts,
  suppliedFindingPath,
} from "@/lib/pulls/review-workbench";

const headSha = "a".repeat(40);
const comparisonKey = JSON.stringify({
  headSha,
  targetBranch: "main",
  refs: { baseSha: "b".repeat(40), startSha: "c".repeat(40), headSha },
});
describe("private review workbench", () => {
  it("reads only explicit structured headings, never code-fenced examples or path escapes", () => {
    const rows = parseReviewFindings(
      "~~~\n### [HIGH] [NEW] sample.ts:2 — example\n~~~\n### [HIGH] [NEW] src/entry.ts:42 — Missing guard\nEvidence\n### [LOW] [OLD] ../secret:1 — invalid\n### [MEDIUM] [OLD] src/entry.ts:40 — Wrong result\nMore evidence",
    );
    expect(
      rows.map(({ path, line, side, severity }) => ({
        path,
        line,
        side,
        severity,
      })),
    ).toEqual([
      { path: "src/entry.ts", line: 42, side: "new", severity: "high" },
      { path: "src/entry.ts", line: 40, side: "old", severity: "medium" },
    ]);
    expect(rows[0].detail).toBe("Evidence");
    expect(parseReviewFindings("Possibly src/entry.ts:42 might fail")).toEqual(
      [],
    );
  });
  it("validates actual side and hunk ranges, not a nearby guessed line", () => {
    const patch =
      "diff --git a/src/entry.ts b/src/entry.ts\n--- a/src/entry.ts\n+++ b/src/entry.ts\n@@ -40,2 +41,2 @@\n-old\n+new\n context";
    expect(hasPatchAnchor(patch, { side: "old", line: 40 })).toBe(true);
    expect(hasPatchAnchor(patch, { side: "new", line: 41 })).toBe(true);
    expect(hasPatchAnchor(patch, { side: "new", line: 40 })).toBe(false);
    expect(hasPatchAnchor(patch, { side: "old", line: 42 })).toBe(false);
  });
  it("requires all exact GitLab refs, exact same comparison, and allowed path", () => {
    const record = {
      headSha,
      workbench: {
        format: "finding-headings-v1" as const,
        provider: "codex-cli" as const,
        comparisonKey,
        suppliedFiles: 1,
        eligiblePaths: ["src/entry.ts"],
        diffTruncated: false,
        filesUnknown: false,
      },
    };
    expect(currentReviewAnchor(record, headSha, comparisonKey)).toBe(true);
    expect(
      currentReviewAnchor(
        record,
        headSha,
        comparisonKey.replace("main", "other"),
      ),
    ).toBe(false);
    expect(currentReviewAnchor(record, "d".repeat(40), comparisonKey)).toBe(
      false,
    );
    expect(expectedReviewRefs(JSON.stringify({ headSha }))).toBeUndefined();
    expect(suppliedFindingPath(record, "src/entry.ts")).toBe(true);
    expect(suppliedFindingPath(record, "hidden.ts")).toBe(false);
  });
  it("loads bounded explicit personal prompts without reconstructing private history", () => {
    expect(
      readSavedReviewPrompts(
        '[{"id":"one","name":"Regression","text":"Check tests"},{"id":"bad","text":42}]',
      ),
    ).toEqual([{ id: "one", name: "Regression", text: "Check tests" }]);
    expect(readSavedReviewPrompts("invalid")).toEqual([]);
  });
});
