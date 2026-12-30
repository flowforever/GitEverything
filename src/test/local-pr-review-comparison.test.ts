import { beforeEach, describe, expect, it, vi } from "vitest";
import { gitLocalReviewDiff } from "@/lib/git/api";
import type { LocalReviewComparison } from "@/lib/git/types";
import {
  localReviewComparisonKey,
  localReviewContext,
} from "@/lib/pulls/local-review-comparison";

vi.mock("@/lib/git/api", async (original) => ({
  ...(await original<typeof import("@/lib/git/api")>()),
  gitLocalReviewDiff: vi.fn(),
}));
const pins: LocalReviewComparison = {
  baseSha: "a".repeat(40),
  headSha: "b".repeat(40),
  ahead: [],
};
const build = (p: LocalReviewComparison | undefined, isCurrent = () => true) =>
  localReviewContext({
    repoPath: "/fixture",
    base: "main",
    head: "feature",
    title: "Local fixture",
    body: "",
    pins: p,
    isCurrent,
  });
const diff = {
  text: "+change",
  truncated: false,
  files: [],
  excludedFiles: 0,
  unreadableFiles: 0,
};
beforeEach(() => vi.resetAllMocks());
describe("local Review context", () => {
  it("keys both immutable OIDs; uses exact native pinned three-dot diff only on explicit load", async () => {
    vi.mocked(gitLocalReviewDiff).mockResolvedValue(diff);
    const context = build(pins);
    expect(context.headSha).toBe(pins.headSha);
    expect(context.comparisonKey).toBe(localReviewComparisonKey(pins));
    expect(context.comparisonKey).not.toBe(
      localReviewComparisonKey({ ...pins, baseSha: "c".repeat(40) }),
    );
    expect(gitLocalReviewDiff).not.toHaveBeenCalled();
    expect(await context.loadDiff()).toEqual({
      text: "+change",
      truncated: false,
      files: [],
    });
    expect(gitLocalReviewDiff).toHaveBeenCalledWith(
      "/fixture",
      "main",
      "feature",
      pins.baseSha,
      pins.headSha,
      200000,
    );
  });
  it("fails closed on absent/malformed pins or stale selection before native read", async () => {
    for (const c of [
      build(undefined),
      build({ ...pins, baseSha: "main" }),
      build(pins, () => false),
    ]) {
      await expect(c.loadDiff()).rejects.toThrow("comparison changed");
    }
    expect(gitLocalReviewDiff).not.toHaveBeenCalled();
  });
  it("refuses late native diff after PR or comparison changes", async () => {
    let current = true;
    let resolve!: (result: typeof diff) => void;
    vi.mocked(gitLocalReviewDiff).mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const promise = build(pins, () => current).loadDiff();
    current = false;
    resolve(diff);
    await expect(promise).rejects.toThrow("comparison changed");
  });
  it("does not fall back to mutable branch diff after native stale-tip rejection", async () => {
    vi.mocked(gitLocalReviewDiff).mockRejectedValue(
      new Error("Local review comparison changed"),
    );
    await expect(build(pins).loadDiff()).rejects.toThrow("comparison changed");
    expect(gitLocalReviewDiff).toHaveBeenCalledTimes(1);
  });
});
