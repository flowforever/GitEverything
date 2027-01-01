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
