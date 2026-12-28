import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  findingRows,
  LatestReviewSummary,
  ReviewFindingCard,
} from "@/features/pulls/ReviewFindingCenter";
import {
  currentReviewAnchor,
  hasPatchAnchor,
  type ReviewFinding,
  suppliedFindingPath,
} from "@/lib/pulls/review-workbench";
import type { PersistedReview } from "@/lib/pulls/reviews-history";

const headSha = "a".repeat(40);
const comparisonKey = JSON.stringify({
  headSha,
  targetBranch: "main",
  refs: { baseSha: "b".repeat(40), startSha: "c".repeat(40), headSha },
});
const patch =
  "diff --git a/src/exact.ts b/src/exact.ts\n--- a/src/exact.ts\n+++ b/src/exact.ts\n@@ -40,2 +41,2 @@\n-before()\n+after()\n context\n";
const record: PersistedReview = {
  schemaVersion: 1,
  id: "review-exact-record",
  kind: "remote",
  ref: "7",
  lens: "origin",
  mode: "general",
  model: "fixture",
  title: "Synthetic MR",
  text: "### [HIGH] [NEW] src/exact.ts:41 — New value\nNew side evidence.\n### [MEDIUM] [OLD] src/exact.ts:40 — Old value\nOld side evidence.\n### [LOW] [NEW] src/exact.ts:40 — Wrong side\nUnverified line.\n### [LOW] [NEW] private.ts:41 — Excluded file\nUnverified path.",
  headSha,
  startedAt: 100,
  finishedAt: 200,
  workbench: {
    format: "finding-headings-v1",
    provider: "codex-cli",
    comparisonKey,
    suppliedFiles: 1,
    eligiblePaths: ["src/exact.ts"],
    diffTruncated: false,
    filesUnknown: false,
  },
};
const canNavigate = (
  r: PersistedReview,
  f: ReviewFinding,
  comparison = comparisonKey,
) =>
  currentReviewAnchor(r, headSha, comparison) &&
  suppliedFindingPath(r, f.path) &&
  f.path === "src/exact.ts" &&
  hasPatchAnchor(patch, f);

describe("GE-AI-003 exact finding display and eligibility contract", () => {
  it("offers only verified old/new anchors with exact severity, evidence, path and line; stale comparison disables all", async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup();
    const view = render(
      <LatestReviewSummary
        record={record}
        currentHead={headSha}
        comparisonKey={comparisonKey}
        canNavigate={canNavigate}
        onOpen={onOpen}
      />,
    );
    const buttons = screen.getAllByRole("button", {
      name: /value|Wrong side|Excluded file/,
    });
    expect(buttons).toHaveLength(4);
    const fresh = screen.getByRole("button", {
      name: /HIGH New value src\/exact.ts:41/,
    });
    const old = screen.getByRole("button", {
      name: /MEDIUM Old value src\/exact.ts:40/,
    });
    expect(fresh).toBeEnabled();
    expect(old).toBeEnabled();
    expect(screen.getByRole("button", { name: /Wrong side/ })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /Excluded file/ }),
    ).toBeDisabled();
    await user.click(fresh);
    await user.click(old);
    expect(
      onOpen.mock.calls.map(([r, f]) => [
        r.id,
        f.severity,
        f.side,
        f.path,
        f.line,
        f.detail,
      ]),
    ).toEqual([
      [record.id, "high", "new", "src/exact.ts", 41, "New side evidence."],
      [record.id, "medium", "old", "src/exact.ts", 40, "Old side evidence."],
    ]);
    const staleKey = comparisonKey.replace("main", "other");
    view.rerender(
      <LatestReviewSummary
        record={record}
        currentHead={headSha}
        comparisonKey={staleKey}
        canNavigate={(r, f) => canNavigate(r, f, staleKey)}
        onOpen={onOpen}
      />,
    );
    for (const button of screen.getAllByRole("button", {
      name: /value|Wrong side|Excluded file/,
    }))
      expect(button).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Open all in Changes" }),
    ).not.toBeInTheDocument();
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("renders each verified finding's verbatim private evidence and severity without acting on other findings", async () => {
    const onDismiss = vi.fn(),
      onAsk = vi.fn(),
      onDraft = vi.fn();
    const [fresh, old] = findingRows(record);
    const view = render(
      <ReviewFindingCard
        finding={fresh}
        onDismiss={onDismiss}
        onAsk={onAsk}
        onDraft={onDraft}
      />,
    );
    const card = screen.getByRole("article");
    expect(within(card).getByText("HIGH")).toHaveAttribute(
      "data-review-severity",
      "high",
    );
    expect(within(card).getByText("New side evidence.")).toBeVisible();
    expect(
      within(card).queryByText("Old side evidence."),
    ).not.toBeInTheDocument();
    expect(within(card).getByText("Private")).toBeVisible();
    expect(onAsk).not.toHaveBeenCalled();
    expect(onDraft).not.toHaveBeenCalled();
    view.rerender(
      <ReviewFindingCard
        finding={old}
        onDismiss={onDismiss}
        onAsk={onAsk}
        onDraft={onDraft}
      />,
    );
    expect(within(card).getByText("MEDIUM")).toHaveAttribute(
      "data-review-severity",
      "medium",
    );
    expect(within(card).getByText("Old side evidence.")).toBeVisible();
    expect(
      within(card).queryByText("New side evidence."),
    ).not.toBeInTheDocument();
    await userEvent.click(
      within(card).getByRole("button", { name: "Dismiss finding" }),
    );
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onAsk).not.toHaveBeenCalled();
    expect(onDraft).not.toHaveBeenCalled();
  });
});
