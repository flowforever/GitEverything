import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FindingRecheck } from "@/features/pulls/FindingRecheck";
import { streamAi } from "@/lib/ai/stream";
import {
  buildFindingRecheckPrompt,
  clearReviewFeedback,
  feedbackPromptHint,
  findingRecheckResults,
  parseReviewFindings,
  REVIEW_HABITS_OPT_IN_KEY,
  readReviewFeedback,
  recordReviewFeedback,
} from "@/lib/pulls/review-workbench";
import type { PersistedReview } from "@/lib/pulls/reviews-history";
import { appendFindingRecheck } from "@/lib/pulls/reviews-history";

vi.mock("@/lib/ai/stream", () => ({ streamAi: vi.fn() }));
vi.mock("@/lib/pulls/reviews-history", async (original) => ({
  ...(await original<typeof import("@/lib/pulls/reviews-history")>()),
  appendFindingRecheck: vi.fn(),
}));
const headSha = "a".repeat(40);
const comparisonKey = JSON.stringify({
  headSha,
  targetBranch: "main",
  refs: { baseSha: "b".repeat(40), startSha: "c".repeat(40), headSha },
});
const text = "### [HIGH] [NEW] foo.ts:2 — Missing guard\nEvidence";
const finding = parseReviewFindings(text)[0];
const original: PersistedReview = {
  schemaVersion: 1,
  id: "original",
  kind: "remote",
  ref: "42",
  mode: "general",
  model: "fixture",
  title: "MR",
  text,
  headSha,
  startedAt: Date.now() - 100,
  finishedAt: Date.now() - 10,
};
const ai = {
  provider: "codex-cli" as const,
  model: "fixture",
  ollamaBaseUrl: "",
  openaiCompatibleBaseUrl: "",
};
function mount(isCurrent = () => true) {
  const onSaved = vi.fn();
  render(
    <FindingRecheck
      record={original}
      finding={finding}
      repoPath="/fixture"
      comparisonKey={comparisonKey}
      patch="@@ -1,1 +2,1 @@\n-old\n+new"
      ai={ai}
      isCurrent={isCurrent}
      onSaved={onSaved}
    />,
  );
  return { onSaved };
}
describe("private finding recheck", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });
  it("explicitly runs the exact comparison and saves a separate receipt, preserving original finding", async () => {
    vi.mocked(streamAi).mockImplementation(async (opts) =>
      opts.setText("Inconclusive — needs evidence"),
    );
    vi.mocked(appendFindingRecheck).mockResolvedValue(true);
    const { onSaved } = mount();
    expect(streamAi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Re-check finding" }));
    await screen.findByText("Inconclusive — needs evidence");
    expect(streamAi).toHaveBeenCalledWith(
      expect.objectContaining({
        headSha,
        strictReviewHead: true,
        rejectRefusal: true,
      }),
    );
    expect(appendFindingRecheck).toHaveBeenCalledWith(
      "/fixture",
      "original",
      expect.objectContaining({
        headSha,
        comparisonKey,
        findingId: finding.id,
        text: "Inconclusive — needs evidence",
        coverage: "single-file",
      }),
    );
    expect(onSaved).toHaveBeenCalled();
    expect(
      JSON.parse(vi.mocked(streamAi).mock.calls[0][0].prompt).comparison,
    ).toEqual({ headSha, comparisonKey });
    expect(original.text).toBe(text);
  });
  it("does not start stale selection and drops result if selection changes mid-run", async () => {
    let current = false;
    vi.mocked(streamAi).mockImplementation(async (opts) => {
      current = false;
      opts.setText("Stale");
    });
    mount(() => current);
    fireEvent.click(screen.getByRole("button", { name: "Re-check finding" }));
    expect(streamAi).not.toHaveBeenCalled();
    current = true;
    fireEvent.click(screen.getByRole("button", { name: "Re-check finding" }));
    await waitFor(() => expect(streamAi).toHaveBeenCalledTimes(1));
    expect(appendFindingRecheck).not.toHaveBeenCalled();
    expect(screen.queryByText("Stale")).toBeNull();
  });
  it("bounds patch context and records coverage; only matching identity results are shown", () => {
    expect(
      buildFindingRecheckPrompt(finding, "x".repeat(100000)).coverage,
    ).toBe("truncated-single-file");
    const row = {
      id: "result",
      findingId: finding.id,
      headSha,
      comparisonKey,
      provider: "codex-cli",
      model: "fixture",
      text: "Evidence",
      startedAt: Date.now() - 10,
      finishedAt: Date.now(),
      coverage: "single-file",
    };
    expect(
      findingRecheckResults(
        [row, { ...row, headSha: "other" }],
        finding,
        headSha,
        comparisonKey,
      ),
    ).toEqual([row]);
    expect(findingRecheckResults([row], finding, headSha, "stale")).toEqual([]);
  });
  it("records local explicit feedback only when opted in and can clear it", () => {
    recordReviewFeedback("acceptedDraft");
    expect(readReviewFeedback().acceptedDraft).toBe(0);
    localStorage.setItem(REVIEW_HABITS_OPT_IN_KEY, "true");
    recordReviewFeedback("dismissedFinding");
    recordReviewFeedback("editedPrompt");
    expect(readReviewFeedback()).toEqual({
      acceptedDraft: 0,
      dismissedFinding: 1,
      editedPrompt: 1,
    });
    expect(feedbackPromptHint(readReviewFeedback())).toContain(
      "false positives",
    );
    clearReviewFeedback();
    expect(readReviewFeedback()).toEqual({
      acceptedDraft: 0,
      dismissedFinding: 0,
      editedPrompt: 0,
    });
  });
});
