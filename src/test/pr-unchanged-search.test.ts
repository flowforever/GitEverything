import { beforeEach, expect, it, vi } from "vitest";
import { searchUnchangedFiles } from "@/features/pulls/pr-unchanged-search";
import {
  gitPrSnapshotFile,
  gitPrSnapshotFiles,
} from "@/lib/git/api/pr-snapshot";

vi.mock("@/lib/git/api/pr-snapshot", () => ({
  gitPrSnapshotFile: vi.fn(),
  gitPrSnapshotFiles: vi.fn(),
}));

const scope = {
  repoPath: "/demo",
  number: 1,
  lens: "origin" as const,
  headSha: "3".repeat(40),
  excluded: new Set(["changed.ts", "old.ts"]),
};
const listing = vi.mocked(gitPrSnapshotFiles);
const read = vi.mocked(gitPrSnapshotFile);
const signal = () => new AbortController().signal;
beforeEach(() => {
  listing.mockReset();
  read.mockReset().mockResolvedValue({
    base64: btoa("needle"),
    mime: null,
    tooLarge: false,
    size: 6,
  });
});

it("bounds scan batches and resumes without counting the same files twice", async () => {
  listing.mockResolvedValue(
    [
      ...Array.from(
        { length: 1001 },
        (_, i) => `a-${String(i).padStart(4, "0")}.ts`,
      ),
      "changed.ts",
      "old.ts",
    ].map((path) => ({ path, undecodable: false })),
  );
  const first = await searchUnchangedFiles(scope, "needle", false, signal());
  expect(first).toMatchObject({
    total: 1000,
    files: 1000,
    nextOffset: 1000,
    partial: false,
  });
  expect(first.matches).toHaveLength(500);
  const done = await searchUnchangedFiles(
    scope,
    "needle",
    false,
    signal(),
    first,
  );
  expect(done).toMatchObject({
    total: 1001,
    files: 1001,
    nextOffset: null,
    partial: false,
  });
  expect(read).toHaveBeenCalledTimes(1001);
  expect(read).not.toHaveBeenCalledWith(
    scope.repoPath,
    scope.headSha,
    "changed.ts",
    "origin",
  );
  expect(read).not.toHaveBeenCalledWith(
    scope.repoPath,
    scope.headSha,
    "old.ts",
    "origin",
  );
});

it("reports unreadable files as partial instead of claiming no matches in the snapshot", async () => {
  listing.mockResolvedValue([
    { path: "big.ts", undecodable: false },
    { path: "bad.ts", undecodable: false },
  ]);
  read.mockResolvedValueOnce(null).mockResolvedValueOnce({
    base64: null,
    size: 3000000,
    mime: null,
    tooLarge: true,
  });
  expect(
    await searchUnchangedFiles(scope, "needle", true, signal()),
  ).toMatchObject({ total: 0, nextOffset: null, partial: true });
});
