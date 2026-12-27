import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiSettings } from "@/lib/ai/types";
import { currentReviewAnchor } from "@/lib/pulls/review-workbench";
import {
  getLatestReview,
  listPartialReviews,
  listReviews,
  saveReview,
} from "@/lib/pulls/reviews-history";
import {
  cancelReview,
  type ReviewContext,
  type ReviewTarget,
  resetReview,
  reviewKey,
  startReview,
  useReviewRun,
} from "@/lib/stores/reviews";
import { type Part, streamResult, text } from "./ai-stream-parts";

const streamTextMock = vi.hoisted(() => vi.fn());
const data = vi.hoisted(() => new Map<string, unknown>());
const native = vi.hoisted(() => ({
  run: vi.fn(),
  cancel: vi.fn(),
  pin: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@/lib/ai/agent", async (original) => ({
  ...(await original<typeof import("@/lib/ai/agent")>()),
  runAgentReview: native.run,
  cancelAgentReview: native.cancel,
}));
vi.mock("@/lib/plugin-store", () => ({
  memoizedStoreLoader: () => async () => ({
    get: async (key: string) => structuredClone(data.get(key)),
    set: async (key: string, value: unknown) => {
      data.set(key, structuredClone(value));
    },
    save: async () => undefined,
  }),
  reloadToleratingEmptyStore: async () => undefined,
}));
vi.mock("@/lib/app-store-lock", () => ({
  withAppStoreLock: (_file: string, fn: () => Promise<unknown>) => fn(),
}));
vi.mock("@/lib/plugin-store-rollback", () => ({
  writeWithRollback: (_store: unknown, fn: () => Promise<unknown>) => fn(),
}));

vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  streamText: streamTextMock,
}));
vi.mock("@/lib/ai/model-factory", () => ({ createModel: () => ({}) }));
vi.mock("@/lib/git/api", () => ({
  getSecret: async () => "test-key",
  gitFetchObjects: async () => undefined,
  gitRemoveWorktree: native.remove,
  gitReviewWorktree: native.pin,
  forgePrExternalReviews: async () => [],
  readRepoInstructions: async () => null,
}));
vi.mock("@/lib/settings/api", () => ({
  loadSettings: async () => ({ aiIgnorePatterns: [], globalInstructions: "" }),
}));
vi.mock("@/lib/ai/ignore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/ignore")>()),
  aiExcludePatterns: async () => [],
  filterDiffByAiIgnore: async (a: { text: string; files: unknown[] }) => ({
    text: a.text,
    files: a.files,
    excludedFiles: 0,
  }),
}));
vi.mock("@/lib/ai/prior-context", () => ({
  resolvePriorContext: async () => ({}),
}));
vi.mock("@/lib/ai/external-context", () => ({
  resolveExternalContext: async () => ({}),
}));
vi.mock("@/lib/ai/own-context", () => ({
  resolveOwnCommentsContext: async () => ({}),
}));
vi.mock("@/lib/ai/notes-context", () => ({
  resolveReviewerNotesContext: async () => ({}),
}));
vi.mock("@/lib/ai/docs-context", () => ({
  resolveDocSurfacesContext: async () => ({}),
}));
vi.mock("@/lib/ai/context-budget", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/ai/context-budget")>();
  return {
    ...real,
    resolveBudgetProfile: async () => real.DEFAULT_BUDGET_PROFILE,
  };
});
vi.mock("@/lib/pulls/reviews-history", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/pulls/reviews-history")>();
  return { ...actual, saveReview: vi.fn(actual.saveReview) };
});
vi.mock("@/lib/notifications/emit", () => ({ emitNotification: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/git/repo-identity", async (original) => ({
  ...(await original<typeof import("@/lib/git/repo-identity")>()),
  repoIdentity: async (p: string) => p,
  foldIdentityKey: async (
    _store: unknown,
    _tag: string,
    _repo: string,
    identity: string,
  ) => identity,
}));

const settings = { provider: "openai", model: "m" } as AiSettings;
const target: ReviewTarget = {
  kind: "remote",
  repoPath: "/r",
  repoName: "r",
  lens: "origin",
  ref: "7",
};
const HEAD = "a".repeat(40);
const comparison = (headSha: string) =>
  JSON.stringify({
    headSha,
    targetBranch: "main",
    refs: { baseSha: "b".repeat(40), startSha: "c".repeat(40), headSha },
  });
const context: ReviewContext = {
  headSha: HEAD,
  comparisonKey: comparison(HEAD),
  title: "t",
  body: "",
  commitSubjects: [],
  repoPath: "/r",
  lens: "origin",
  loadDiff: async () => ({
    text: "diff --git a/f b/f\n+x\n",
    truncated: false,
    files: [],
  }),
};

const streamOf = (parts: Part[]) =>
  streamTextMock.mockReturnValue(streamResult(parts));

const key = reviewKey(target);
const state = () => {
  const hook = renderHook(() => useReviewRun(target));
  const current = hook.result.current;
  hook.unmount();
  return current;
};

describe("single-pass review store with an API provider", () => {
  beforeEach(() => {
    streamTextMock.mockReset();
    vi.mocked(saveReview).mockClear();
    data.clear();
    native.run.mockReset();
    native.cancel.mockReset().mockResolvedValue(undefined);
    native.pin.mockReset().mockResolvedValue("/r/pinned-review");
    native.remove.mockReset().mockResolvedValue(undefined);
    resetReview(key);
  });

  it("ends a refused review in error with no text and nothing saved", async () => {
    streamOf([
      ...text("I can't help with that."),
      { type: "finish", finishReason: "content-filter" },
    ]);
    await startReview(target, "t", settings, "general", context);
    const run = state();
    expect(run.phase).toBe("error");
    expect(run.error).toContain("declined to review");
    expect(run.text).toBe("");
    expect(saveReview).not.toHaveBeenCalled();
  });

  it("saves a normal stop", async () => {
    streamOf([
      ...text("Looks good."),
      { type: "finish", finishReason: "stop" },
    ]);
    await startReview(target, "t", settings, "general", context);
    const run = state();
    expect(run.phase).toBe("done");
    expect(run.text).toBe("Looks good.");
    expect(saveReview).toHaveBeenCalledTimes(1);
    await waitFor(async () =>
      expect(
        await listReviews("/r", "origin", "remote", "7", { fresh: true }),
      ).toHaveLength(1),
    );
  });
  it("streams progress across observer unmount and persists one exact revision result on reattach", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    streamTextMock.mockReturnValue({
      fullStream: (async function* () {
        yield* text("first evidence");
        await gate;
        yield* text(" then final evidence");
        yield { type: "finish", finishReason: "stop" };
      })(),
    });
    const first = renderHook(() => useReviewRun(target));
    let running!: Promise<void>;
    await act(async () => {
      running = startReview(target, "t", settings, "general", context, {
        structured: true,
      });
    });
    await waitFor(() =>
      expect(first.result.current.text).toBe("first evidence"),
    );
    expect(first.result.current.phase).toBe("running");
    expect(first.result.current.startedAt).toEqual(expect.any(Number));
    expect(first.result.current.endedAt).toBeUndefined();
    first.unmount();
    const other = renderHook(() => useReviewRun({ ...target, ref: "8" }));
    expect(other.result.current.phase).toBe("idle");
    expect(other.result.current.text).toBe("");
    // Reattach without restarting the provider.
    const second = renderHook(() => useReviewRun(target));
    expect(second.result.current.text).toBe("first evidence");
    await act(async () => {
      release();
      await running;
    });
    expect(second.result.current).toMatchObject({
      phase: "done",
      generating: false,
      text: "first evidence then final evidence",
    });
    expect(streamTextMock).toHaveBeenCalledTimes(1);
    await waitFor(async () =>
      expect(
        await listReviews("/r", "origin", "remote", "7", { fresh: true }),
      ).toHaveLength(1),
    );
    const [saved] = await listReviews("/r", "origin", "remote", "7", {
      fresh: true,
    });
    expect(saved).toMatchObject({
      id: second.result.current.recordId,
      headSha: HEAD,
      text: "first evidence then final evidence",
      workbench: { comparisonKey: comparison(HEAD) },
    });
    expect(currentReviewAnchor(saved, HEAD, comparison(HEAD))).toBe(true);
    // Simulated renderer restart: memory reset and fresh history read from the synthetic durable store.
    second.unmount();
    resetReview(key);
    const reopened = renderHook(() => useReviewRun(target));
    expect(reopened.result.current.phase).toBe("idle");
    const reopenedHistory = await listReviews("/r", "origin", "remote", "7", {
      fresh: true,
    });
    expect(reopenedHistory).toEqual([saved]);
    expect(
      currentReviewAnchor(
        reopenedHistory[0],
        "d".repeat(40),
        comparison("d".repeat(40)),
      ),
    ).toBe(false);
    expect(
      currentReviewAnchor(
        reopenedHistory[0],
        HEAD,
        comparison(HEAD).replace("main", "other"),
      ),
    ).toBe(false);
    expect(await listReviews("/r", "origin", "remote", "8")).toEqual([]);
    expect(await listReviews("/r", "upstream", "remote", "7")).toEqual([]);
  });
  it("keeps failed streamed evidence as private partial and never marks the newer revision reviewed", async () => {
    streamOf([
      ...text("earlier complete"),
      { type: "finish", finishReason: "stop" },
    ]);
    await startReview(target, "t", settings, "general", context, {
      structured: true,
    });
    await waitFor(async () =>
      expect(await listReviews("/r", "origin", "remote", "7")).toHaveLength(1),
    );
    const nextHead = "d".repeat(40);
    streamOf([
      ...text("incomplete evidence"),
      { type: "error", error: new Error("fixture interrupted") },
    ]);
    await startReview(
      target,
      "t",
      settings,
      "general",
      { ...context, headSha: nextHead, comparisonKey: comparison(nextHead) },
      { structured: true },
    );
    const current = state();
    expect(current).toMatchObject({
      phase: "error",
      generating: false,
      text: "incomplete evidence",
      error: expect.stringContaining("fixture interrupted"),
    });
    await waitFor(async () =>
      expect(
        await listPartialReviews("/r", "origin", "remote", "7"),
      ).toHaveLength(1),
    );
    resetReview(key);
    expect(
      await listPartialReviews("/r", "origin", "remote", "7"),
    ).toMatchObject([
      {
        headSha: nextHead,
        text: "incomplete evidence",
        phase: "error",
        error: expect.stringContaining("fixture interrupted"),
      },
    ]);
    expect(
      await listReviews("/r", "origin", "remote", "7", { fresh: true }),
    ).toMatchObject([{ headSha: HEAD, text: "earlier complete" }]);
    expect(
      (
        await getLatestReview("/r", "origin", "remote", "7", "general", {
          fresh: true,
        })
      )?.headSha,
    ).toBe(HEAD);
    expect(await listPartialReviews("/r", "upstream", "remote", "7")).toEqual(
      [],
    );
    expect(await listPartialReviews("/r", "origin", "remote", "8")).toEqual([]);
  });
  it("cancels the exact pinned CLI run, releases it and rejects late events from overwriting a successor", async () => {
    let first!: Parameters<typeof import("@/lib/ai/agent").runAgentReview>[0];
    let release!: (v: null) => void;
    native.run.mockImplementationOnce((args) => {
      first = args;
      args.onEvent({ kind: "delta", text: "older live partial" });
      return new Promise<null>((resolve) => {
        release = resolve;
      });
    });
    const cli = {
      provider: "codex-cli",
      model: "fixture",
      cliRepoAware: true,
    } as AiSettings;
    const live = renderHook(() => useReviewRun(target));
    let oldRun!: Promise<void>;
    await act(async () => {
      oldRun = startReview(target, "t", cli, "general", context, {
        structured: true,
      });
    });
    await waitFor(() =>
      expect(live.result.current.text).toBe("older live partial"),
    );
    expect(native.pin).toHaveBeenCalledExactlyOnceWith("/r", HEAD, true);
    expect(first.repoPath).toBe("/r/pinned-review");
    await act(async () => {
      cancelReview(key);
    });
    expect(live.result.current).toMatchObject({
      phase: "cancelled",
      generating: false,
      text: "older live partial",
    });
    expect(native.cancel).toHaveBeenCalledExactlyOnceWith(first.reviewId);
    // Start independent successor while cancelled transport is still unwinding.
    streamOf([
      ...text("new complete"),
      { type: "finish", finishReason: "stop" },
    ]);
    await act(async () => {
      await startReview(target, "new", settings, "general", context, {
        structured: true,
      });
    });
    await act(async () => {
      first.onEvent({
        kind: "done",
        text: "obsolete terminal",
        isError: false,
        costUsd: null,
      });
      release(null);
      await oldRun;
    });
    expect(live.result.current).toMatchObject({
      phase: "done",
      text: "new complete",
    });
    expect(native.remove).toHaveBeenCalledExactlyOnceWith(
      "/r",
      "/r/pinned-review",
    );
    await waitFor(async () =>
      expect(await listReviews("/r", "origin", "remote", "7")).toHaveLength(1),
    );
    expect(await listReviews("/r", "origin", "remote", "7")).toMatchObject([
      { text: "new complete" },
    ]);
    expect(await listPartialReviews("/r", "origin", "remote", "7")).toEqual([]);
  });
});
