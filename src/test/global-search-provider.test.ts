import { describe, expect, it, vi } from "vitest";
import {
  continueLocalSearch,
  remoteRepositoryWaves,
  type SearchReport,
} from "@/features/global-search/providers";
import { forgeStatus, gitLog, gitStatus, validateRepo } from "@/lib/git/api";
import type { RecentRepo } from "@/lib/settings/api";
import { invoke } from "@/lib/tauri/invoke";

vi.mock("@/lib/git/api", () => ({
  validateRepo: vi.fn(),
  forgeStatus: vi.fn(),
  gitStatus: vi.fn(),
  gitLog: vi.fn(),
}));
vi.mock("@/lib/tauri/invoke", () => ({ invoke: vi.fn() }));
vi.mock("@/features/repository/repo-keyword-search", () => ({}));
vi.mock("@/lib/git/worktree", () => ({}));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: vi.fn() }));

const repos = Array.from(
  { length: 10 },
  (_, i) =>
    ({
      path: `/repos/r${i}`,
      name: `r${i}`,
      lastOpenedAt: "",
    }) satisfies RecentRepo,
);
function setup() {
  vi.clearAllMocks();
  vi.mocked(validateRepo).mockImplementation(async (path) => ({
    root: path,
    name: path,
  }));
  vi.mocked(forgeStatus).mockImplementation(
    async (path) =>
      ({
        authenticated: true,
        provider: "github",
        login: "me",
        host: "github.com",
        repo: `team/${path.split("/").at(-1)}`,
      }) as Awaited<ReturnType<typeof forgeStatus>>,
  );
  vi.mocked(invoke).mockImplementation(async (_cmd, args) => {
    const request = args?.request as {
      repoFullName: string;
      review: boolean;
      cursor: string | null;
    };
    return {
      items:
        request.cursor && request.repoFullName === "team/r9" && request.review
          ? [
              {
                contentMatch: true,
                item: {
                  provider: "github",
                  title: "Matched in body",
                  isPullRequest: true,
                  number: 151,
                  repoFullName: request.repoFullName,
                  host: "github.com",
                  url: `https://github.com/${request.repoFullName}/pull/151`,
                },
              },
            ]
          : [],
      nextCursor: request.cursor ? null : "second",
      partial: false,
    } as never;
  });
}
describe("global remote search continuation", () => {
  it("searches beyond eight repositories and one provider page; continuation never rereads earlier pages", async () => {
    setup();
    const controller = new AbortController();
    const waves = remoteRepositoryWaves(repos, "matching", controller.signal);
    const first = await waves.next();
    expect(first.value).toMatchObject({ results: [], more: true });
    expect(invoke).toHaveBeenCalledTimes(20);
    const second = await waves.next();
    expect(second.value).toMatchObject({
      more: false,
      results: [{ label: "Matched in body" }],
    });
    expect(invoke).toHaveBeenCalledTimes(40);
    expect(
      vi
        .mocked(invoke)
        .mock.calls.slice(20)
        .every(
          ([, args]) =>
            (args?.request as { cursor: string } | undefined)?.cursor ===
            "second",
        ),
    ).toBe(true);
  });
  it("retires continuation on abort without reading another provider page", async () => {
    setup();
    const ctrl = new AbortController();
    const waves = remoteRepositoryWaves(repos, "matching", ctrl.signal);
    await waves.next();
    ctrl.abort();
    expect((await waves.next()).done).toBe(true);
    expect(invoke).toHaveBeenCalledTimes(20);
  });
});

it("continues real local commit offsets and refuses paging after a HEAD change", async () => {
  setup();
  const head = "a".repeat(40);
  const status = { branch: { oid: head } } as Awaited<
    ReturnType<typeof gitStatus>
  >;
  vi.mocked(gitStatus).mockResolvedValue(status);
  vi.mocked(gitLog).mockResolvedValue([
    { hash: "b".repeat(40), subject: "older message body match" },
  ] as Awaited<ReturnType<typeof gitLog>>);
  const prior: SearchReport = {
    results: [],
    partial: false,
    failures: 0,
    continuation: [{ kind: "commits", repo: repos[0], skip: 60, head }],
  };
  const result = await continueLocalSearch(
    prior,
    "needle",
    new AbortController().signal,
  );
  expect(gitLog).toHaveBeenCalledWith(repos[0].path, 60, 60, "needle");
  expect(result.results).toMatchObject([{ label: "older message body match" }]);
  expect(result.continuation).toEqual([]);
  vi.mocked(gitLog).mockClear();
  vi.mocked(gitStatus).mockResolvedValue({
    branch: { oid: "c".repeat(40) },
  } as Awaited<ReturnType<typeof gitStatus>>);
  const stale = await continueLocalSearch(
    prior,
    "needle",
    new AbortController().signal,
  );
  expect(gitLog).not.toHaveBeenCalled();
  expect(stale).toMatchObject({ partial: true, results: [] });
});

describe("Bitbucket Cloud global search", () => {
  const viewer = "{f0000000-0000-0000-0000-000000000001}";
  function bitbucket() {
    setup();
    vi.mocked(forgeStatus).mockResolvedValue({
      authenticated: true,
      provider: "bitbucket",
      login: "non-unique stored display name",
      host: "bitbucket.org",
      repo: "team/tools",
    } as Awaited<ReturnType<typeof forgeStatus>>);
  }
  it("uses the live account UUID and one opaque PR continuation, not the issue tracker", async () => {
    bitbucket();
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd === "forge_bitbucket_global_search_identity")
        return viewer as never;
      expect(cmd).toBe("forge_global_repo_search_page");
      expect(args?.request).toMatchObject({
        repoPath: repos[0].path,
        provider: "bitbucket",
        host: "bitbucket.org",
        repoFullName: "team/tools",
        login: viewer,
        review: true,
        query: "matching",
        discussions: true,
      });
      const continued = Boolean(
        (args?.request as { cursor?: string } | undefined)?.cursor,
      );
      return {
        items: continued
          ? [
              {
                contentMatch: true,
                item: {
                  provider: "bitbucket",
                  title: "A closed pull request",
                  isPullRequest: true,
                  number: 42,
                  repoFullName: "team/tools",
                  host: "bitbucket.org",
                  url: "https://bitbucket.org/team/tools/pull-requests/42",
                },
              },
            ]
          : [],
        nextCursor: continued ? null : "opaque-native-handle",
        partial: continued,
      } as never;
    });
    const waves = remoteRepositoryWaves(
      [repos[0]],
      "matching",
      new AbortController().signal,
      true,
    );
    expect((await waves.next()).value).toMatchObject({
      more: true,
      partial: false,
      results: [],
    });
    expect(invoke).toHaveBeenCalledTimes(2);
    expect((await waves.next()).value).toMatchObject({
      more: false,
      partial: true,
      results: [{ label: "A closed pull request" }],
    });
    expect(invoke).toHaveBeenCalledTimes(3);
    expect(invoke).toHaveBeenLastCalledWith(
      "forge_global_repo_search_page",
      expect.objectContaining({
        request: expect.objectContaining({ cursor: "opaque-native-handle" }),
      }),
    );
  });

  it("reports a partial result and never searches using a fallback display name", async () => {
    bitbucket();
    vi.mocked(invoke).mockRejectedValue(new Error("identity not proved"));
    const result = await remoteRepositoryWaves(
      [repos[0]],
      "matching",
      new AbortController().signal,
    ).next();
    expect(result.value).toMatchObject({
      more: false,
      partial: true,
      failures: 1,
      results: [],
    });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith(
      "forge_bitbucket_global_search_identity",
      { repoPath: repos[0].path },
    );
  });
});

describe("deep discussion continuation after the repository page is exhausted", () => {
  it.each(["github", "gitlab", "bitbucket"] as const)(
    "keeps %s discussion handles pending, discovers later replies, and doesn't resend earlier pages",
    async (provider) => {
      setup();
      const host =
        provider === "github"
          ? "github.com"
          : provider === "gitlab"
            ? "gitlab.example.test"
            : "bitbucket.org";
      const viewer = "{f0000000-0000-0000-0000-000000000001}";
      vi.mocked(forgeStatus).mockResolvedValue({
        authenticated: true,
        provider,
        login: "me",
        host,
        repo: "team/project",
      } as Awaited<ReturnType<typeof forgeStatus>>);
      vi.mocked(invoke).mockImplementation(async (cmd, args) => {
        if (
          provider === "bitbucket" &&
          cmd === "forge_bitbucket_global_search_identity"
        )
          return viewer as never;
        expect(cmd).toBe("forge_global_repo_search_page");
        const request = args?.request as {
          cursor: string | null;
          review: boolean;
          query: string;
          discussions: boolean;
        };
        expect(request).toMatchObject({
          query: "needle",
          discussions: true,
          login: provider === "bitbucket" ? viewer : "me",
          host,
          repoFullName: "team/project",
        });
        if (!request.review)
          return { items: [], nextCursor: null, partial: false } as never;
        switch (request.cursor) {
          case null:
            return {
              items: [],
              nextCursor: "native-first-discussion-handle",
              partial: false,
            } as never;
          case "native-first-discussion-handle":
            return {
              items: [],
              nextCursor: "native-nested-reply-handle",
              partial: false,
            } as never;
          case "native-nested-reply-handle":
            return {
              items: [
                {
                  contentMatch: true,
                  item: {
                    provider,
                    title: "Previously unrelated title",
                    isPullRequest: true,
                    number: 7,
                    repoFullName: "team/project",
                    host,
                    url: `https://${host}/team/project/${provider === "github" ? "pull" : provider === "gitlab" ? "-/merge_requests" : "pull-requests"}/7`,
                  },
                },
              ],
              nextCursor: null,
              partial: false,
            } as never;
          default:
            throw new Error("unexpected cursor");
        }
      });
      const controller = new AbortController();
      const waves = remoteRepositoryWaves(
        [repos[0]],
        "needle",
        controller.signal,
        true,
      );
      expect((await waves.next()).value).toMatchObject({
        more: true,
        partial: false,
        results: [],
      });
      expect((await waves.next()).value).toMatchObject({
        more: true,
        partial: false,
        results: [],
      });
      expect((await waves.next()).value).toMatchObject({
        more: false,
        partial: false,
        results: [
          {
            label: "Previously unrelated title",
            detail: expect.stringContaining("matching description/discussion"),
          },
        ],
      });
      expect(invoke).toHaveBeenCalledTimes(4);
      expect(
        vi
          .mocked(invoke)
          .mock.calls.filter(([cmd]) => cmd === "forge_global_repo_search_page")
          .map(
            ([, args]) =>
              args?.request as { review: boolean; cursor: string | null },
          )
          .filter((request) => request.review)
          .map((request) => request.cursor),
      ).toEqual([
        null,
        "native-first-discussion-handle",
        "native-nested-reply-handle",
      ]);
    },
  );
});
