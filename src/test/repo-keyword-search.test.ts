import { beforeEach, expect, it, vi } from "vitest";
import { searchUnchangedFiles } from "@/features/pulls/pr-unchanged-search";
import {
  type RepoSearchSnapshot,
  repoSearchKey,
  repoUnchangedScope,
  searchRepoChanges,
  validateRepoSearchMatch,
} from "@/features/repository/repo-keyword-search";
import {
  gitCommitFileDiff,
  gitDiffFile,
  gitFileBase64,
  gitListFilesAtCommit,
  gitStatus,
} from "@/lib/git/api";
import type { RepoStatus } from "@/lib/git/types";

vi.mock("@/lib/git/api", () => ({
  gitStatus: vi.fn(),
  gitDiffFile: vi.fn(),
  gitCommitFileDiff: vi.fn(),
  gitFileBase64: vi.fn(),
  gitListFilesAtCommit: vi.fn(),
}));
const repoPath = "/demo";
const SHA = "a".repeat(40),
  NEXT = "b".repeat(40);
const status: RepoStatus = {
  branch: { name: "main", oid: SHA } as RepoStatus["branch"],
  entries: [
    { path: "changed.txt", staged: "modified", unstaged: "modified" },
    { path: "new.txt", staged: null, unstaged: "untracked" },
  ],
};
const work: RepoSearchSnapshot = { kind: "worktree", repoPath, status };
const commit: RepoSearchSnapshot = {
  kind: "commit",
  repoPath,
  hash: SHA,
  paths: ["changed.txt"],
};
const signal = () => new AbortController().signal;
const patch = (path: string, line: number, value: string) => ({
  filePath: path,
  isBinary: false,
  isTruncated: false,
  text: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -${line} +${line} @@\n-old\n+${value}\n`,
});
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(gitStatus).mockResolvedValue(status);
  vi.mocked(gitDiffFile).mockImplementation(async (_repo, file, staged) =>
    patch(file, staged ? 1 : 7, "needle"),
  );
  vi.mocked(gitCommitFileDiff).mockImplementation(async (_repo, _hash, file) =>
    patch(file, 8, "needle"),
  );
  vi.mocked(gitListFilesAtCommit).mockResolvedValue(
    ["changed.txt", "same.txt"].map((path) => ({ path, undecodable: false })),
  );
  vi.mocked(gitFileBase64).mockResolvedValue({
    base64: btoa("a\nneedle\n"),
    size: 9,
    mime: null,
    tooLarge: false,
  });
});

it("searches staged and unstaged exactly, no inventory read until requested", async () => {
  const result = await searchRepoChanges(work, "needle", false, signal());
  expect(
    result.matches.map(({ path, staged, line }) => ({ path, staged, line })),
  ).toEqual([
    { path: "changed.txt", staged: true, line: 1 },
    { path: "changed.txt", staged: false, line: 7 },
    { path: "new.txt", staged: false, line: 7 },
  ]);
  expect(gitDiffFile).toHaveBeenCalledWith(
    repoPath,
    "new.txt",
    false,
    true,
    false,
  );
  expect(gitListFilesAtCommit).not.toHaveBeenCalled();
  const scoped = repoUnchangedScope(work)!;
  const extra = await searchUnchangedFiles(scoped, "needle", false, signal());
  expect(extra.matches).toEqual([
    expect.objectContaining({
      path: "same.txt",
      line: 2,
      source: "unchanged",
      query: "needle",
    }),
  ]);
  expect(gitFileBase64).toHaveBeenCalledWith(repoPath, null, "same.txt", true);
});

it("pins commit scope, and validates the selected worktree side against fresh contents", async () => {
  const patchMatches = await searchRepoChanges(
    commit,
    "needle",
    false,
    signal(),
  );
  expect(patchMatches.matches[0]).toMatchObject({
    path: "changed.txt",
    line: 8,
    side: "new",
  });
  expect(gitCommitFileDiff).toHaveBeenCalledWith(
    repoPath,
    SHA,
    "changed.txt",
    false,
  );
  await searchUnchangedFiles(
    repoUnchangedScope(commit)!,
    "needle",
    false,
    signal(),
  );
  expect(gitFileBase64).toHaveBeenCalledWith(repoPath, SHA, "same.txt", true);
  const workMatches = await searchRepoChanges(work, "needle", false, signal());
  const match = workMatches.matches[0];
  expect(await validateRepoSearchMatch(work, match)).toBe(true);
  vi.mocked(gitDiffFile).mockResolvedValue(patch("changed.txt", 12, "needle"));
  expect(await validateRepoSearchMatch(work, match)).toBe(false);
  vi.mocked(gitStatus).mockResolvedValue({
    ...status,
    branch: { ...status.branch, oid: NEXT },
  });
  expect(await validateRepoSearchMatch(work, match)).toBe(false);
  expect(repoSearchKey(work)).not.toBe(
    repoSearchKey({
      ...work,
      status: { ...status, branch: { ...status.branch, oid: NEXT } },
    }),
  );
});

it("resumes a bounded changed-file scan with no duplicate counts", async () => {
  const many: RepoSearchSnapshot = {
    kind: "commit",
    repoPath,
    hash: SHA,
    paths: Array.from({ length: 1001 }, (_, i) => `file-${i}.txt`),
  };
  const first = await searchRepoChanges(many, "needle", false, signal());
  expect(first).toMatchObject({ total: 1000, files: 1000, nextOffset: 1000 });
  const final = await searchRepoChanges(many, "needle", false, signal(), first);
  expect(final).toMatchObject({ total: 1001, files: 1001, nextOffset: null });
  expect(final.matches).toHaveLength(500);
  expect(gitCommitFileDiff).toHaveBeenCalledTimes(1001);
});
