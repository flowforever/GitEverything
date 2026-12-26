import { describe, expect, it, vi } from "vitest";
import {
  findMrLocalWorktree,
  type MrLocalReads,
  mrSourceIdentity,
  readMrLocalStatus,
} from "@/features/pulls/mr-local-worktree";
import type { RepoStatus } from "@/lib/git/types";
import type { UserWorktree } from "@/lib/git/worktree";

const head = "a".repeat(40);
const source = mrSourceIdentity("gitlab", {
  url: "https://git.example.test:8443/group/sub/target/-/merge_requests/7",
  headRepositoryPath: "group/sub/source",
  headRefName: "feat/topic",
})!;
const repo = "/source";
const checkout = "/source/linked";
const origin = {
  provider: "gitlab",
  path: "group/sub/source",
  host: "git.example.test",
  authority: "git.example.test:8443",
};
const status = {
  branch: {
    name: source.branch,
    detached: false,
    oid: head,
    upstreamRemote: "origin",
    upstreamBranch: source.branch,
  },
  entries: [{ path: "src/index.ts", staged: null, unstaged: "modified" }],
} as RepoStatus;

const tree = (
  path: string,
  overrides: Partial<UserWorktree> = {},
): UserWorktree => ({
  path,
  branch: source.branch,
  head,
  isMain: false,
  isDetached: false,
  isLocked: false,
  lockReason: "",
  lastActivityMs: 0,
  ...overrides,
});

function mockReads(overrides: Partial<MrLocalReads> = {}): MrLocalReads {
  return {
    origin: vi.fn(async () => origin),
    validate: vi.fn(async (path) => ({ root: path, name: "source" })),
    list: vi.fn(async () => [tree(checkout)]),
    status: vi.fn(async () => status),
    ...overrides,
  };
}

describe("MR local worktree association", () => {
  it("requires explicit source identity and rejects malformed names", () => {
    const url = "https://example.test/target/-/merge_requests/1";
    expect(
      mrSourceIdentity("gitlab", {
        url,
        headRepositoryPath: null,
        headRefName: "feat",
      }),
    ).toBeNull();
    expect(
      mrSourceIdentity("gitlab", {
        url,
        headRepositoryPath: "group/../repo",
        headRefName: "feat",
      }),
    ).toBeNull();
    expect(source.repoFullName).toBe("group/sub/source");
    expect(source.url).toBe("https://git.example.test:8443");
  });

  it("finds one exact linked branch across repeated repo paths", async () => {
    const api = mockReads();
    await expect(
      findMrLocalWorktree(source, [repo, repo], undefined, api),
    ).resolves.toEqual({ kind: "matched", path: checkout });
    expect(api.status).toHaveBeenCalledExactlyOnceWith(checkout);
  });

  it.each([
    { path: "other/sub/source" },
    { path: "group/sub/target" },
    { authority: "git.example.test" },
    { host: "evil.example.test" },
    { provider: "github" },
  ])(
    "rejects exact branch in a different source identity: %j",
    async (mismatch) => {
      const api = mockReads({
        origin: vi.fn(async () => ({ ...origin, ...mismatch })),
      });
      await expect(
        findMrLocalWorktree(source, [repo], undefined, api),
      ).resolves.toEqual({ kind: "missing" });
      expect(api.list).not.toHaveBeenCalled();
    },
  );

  it("does not guess amongst distinct matching worktrees", async () => {
    const api = mockReads({
      list: vi.fn(async () => [tree(checkout), tree("/other/linked")]),
    });
    await expect(
      findMrLocalWorktree(source, [repo], undefined, api),
    ).resolves.toEqual({ kind: "ambiguous" });
  });

  it("deduplicates paths from multiple registered aliases", async () => {
    const api = mockReads();
    await expect(
      findMrLocalWorktree(source, [repo, "/alias"], undefined, api),
    ).resolves.toEqual({ kind: "matched", path: checkout });
  });

  it("refuses main, detached and case-different branch rows", async () => {
    const api = mockReads({
      list: vi.fn(async () => [
        tree(checkout, { isMain: true }),
        tree("/detached", { isDetached: true }),
        tree("/different", { branch: "Feat/topic" }),
      ]),
    });
    await expect(
      findMrLocalWorktree(source, [repo], undefined, api),
    ).resolves.toEqual({ kind: "missing" });
  });

  it("reports an unreadable source Worktree list without picking another", async () => {
    const api = mockReads({
      list: vi.fn(async (path) => {
        if (path === "/unavailable") throw Error("offline");
        return [tree(checkout)];
      }),
    });
    await expect(
      findMrLocalWorktree(source, [repo, "/unavailable"], undefined, api),
    ).resolves.toEqual({ kind: "unavailable" });
  });

  it("does not display stale status after a branch switch, deletion or replacement", async () => {
    const api = mockReads();
    await expect(readMrLocalStatus(source, checkout, api)).resolves.toEqual(
      status,
    );
    vi.mocked(api.status).mockResolvedValue({
      ...status,
      branch: { ...status.branch, name: "other" },
    });
    await expect(readMrLocalStatus(source, checkout, api)).resolves.toBeNull();
    vi.mocked(api.validate).mockRejectedValueOnce(Error("gone"));
    await expect(readMrLocalStatus(source, checkout, api)).rejects.toThrow(
      "gone",
    );
    vi.mocked(api.validate).mockResolvedValue({
      root: checkout,
      name: "source",
    });
    vi.mocked(api.list).mockResolvedValueOnce([
      tree(checkout, { isMain: true }),
    ]);
    await expect(readMrLocalStatus(source, checkout, api)).resolves.toBeNull();
    vi.mocked(api.origin).mockResolvedValueOnce({
      ...origin,
      path: "other/replacement",
    });
    await expect(readMrLocalStatus(source, checkout, api)).resolves.toBeNull();
  });

  it("rejects a local branch with a conflicting tracking route", async () => {
    const api = mockReads({
      status: vi.fn(async () => ({
        ...status,
        branch: { ...status.branch, upstreamRemote: "different" },
      })),
    });
    await expect(readMrLocalStatus(source, checkout, api)).resolves.toBeNull();
  });
});
