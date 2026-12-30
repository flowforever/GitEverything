import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { groupMyWorkByRepository } from "@/features/mywork/mywork-utils";
import {
  MY_WORK_READ_CONTRIBUTION,
  useMyWorkReadContribution,
} from "@/lib/extensions/mywork-read-adapter";
import type { WorkRepoPage } from "@/lib/git/api/work-paging";
import type { MyWorkItem } from "@/lib/git/types";
import type { AppSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { installTransport } from "@/lib/transport";

const host = "git.example.test";
const watch = "https://git.example.test/group/project/-/merge_requests/42";
const item = (
  n: number,
  provider: "github" | "gitlab" = "gitlab",
): MyWorkItem => ({
  provider,
  host: provider === "github" ? "github.com" : host,
  repoFullName: "group/project",
  repoOwner: "group",
  repoName: "project",
  number: n,
  title: `${provider} item ${n}`,
  isPullRequest: true,
  isDraft: false,
  updatedAt: "2026-12-26T12:00:00Z",
  authorLogin: "fixture-author",
  labels: ["a", "z"],
  url:
    provider === "github"
      ? `https://github.com/group/project/pull/${n}`
      : `https://${host}/group/project/-/merge_requests/${n}`,
  targetBranch: "main",
});
const calls: Array<[string, Record<string, unknown> | undefined]> = [];
let nextPage: () => Promise<WorkRepoPage>;
const settings: AppSettings = {
  ...DEFAULT_SETTINGS,
  myWorkIncludeGitHub: false,
  myWorkTeamLabels: ["team-only"],
  myWorkCustomFilters: [
    { id: "custom:fixture", name: "Exact custom", labels: ["z", "a"] },
  ],
  myWorkWatchedMergeRequests: [watch],
};
type Scope = Parameters<typeof useMyWorkReadContribution>[0];
const scope: Scope = {
  active: true,
  settings,
  category: "custom:fixture",
  personalScope: "mine",
  mrStatus: "merged",
  providerFilter: "all",
  filter: "synthetic query",
  author: "fixture-author",
  label: "z",
};
beforeEach(() => {
  calls.length = 0;
  nextPage = async () => ({ items: [item(43)], nextCursor: null });
  installTransport({
    async invoke<T>(command: string, args?: Record<string, unknown>) {
      calls.push([command, args]);
      switch (command) {
        case "gitlab_work_hosts":
          return [host] as T;
        case "gitlab_work_accounts":
          return [
            { host, login: "fixture-gitlab", accountId: "fixture-gl-id" },
          ] as T;
        case "gitlab_work_items":
          return {
            items: [item(args?.section === "watched" ? 42 : 7)],
            truncated: true,
          } as T;
        case "github_work_accounts":
          return [{ host: "github.com", login: "fixture-github" }] as T;
        case "github_work_items":
          return { items: [item(7, "github")], truncated: false } as T;
        case "work_repo_page":
          return (await nextPage()) as T;
        default:
          throw new Error(`Unexpected fixture IPC: ${command}`);
      }
    },
  });
});
function setup(initialProps = scope) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return {
    client,
    ...renderHook(useMyWorkReadContribution, { initialProps, wrapper }),
  };
}
it("selects exact custom queue labels/cache plus account-scoped page and leaves Team and watch settings unchanged", async () => {
  const { result, client } = setup();
  await waitFor(() => expect(result.current.items).toEqual([item(7)]));
  expect(result.current.selectedFilter).toEqual(
    settings.myWorkCustomFilters[0],
  );
  expect(
    client.getQueryData(["gitlab-work", "team", ["a", "z"], "merged", []]),
  ).toEqual({ items: [item(7)], truncated: true });
  expect(calls.filter(([cmd]) => cmd === "gitlab_work_items")).toEqual([
    [
      "gitlab_work_items",
      {
        section: "team",
        labels: ["a", "z"],
        status: "merged",
        watchedUrls: [],
      },
    ],
  ]);
  await waitFor(() =>
    expect(calls.some(([cmd]) => cmd === "gitlab_work_accounts")).toBe(true),
  );
  const group = groupMyWorkByRepository(result.current.items)[0];
  act(() => result.current.loadRepository(group));
  await waitFor(() =>
    expect(result.current.items.map((row) => row.number)).toEqual([7, 43]),
  );
  expect(calls.filter(([cmd]) => cmd === "work_repo_page")).toEqual([
    [
      "work_repo_page",
      {
        request: {
          provider: "gitlab",
          host,
          repoFullName: "group/project",
          login: "fixture-gitlab",
          section: "team",
          status: "merged",
          labels: ["z", "a"],
          watchedUrls: [],
          query: "synthetic query",
          author: "fixture-author",
          label: "z",
          knownUrls: [item(7).url],
          cursor: null,
          limit: 200,
        },
      },
    ],
  ]);
  expect(settings.myWorkTeamLabels).toEqual(["team-only"]);
  expect(settings.myWorkWatchedMergeRequests).toEqual([watch]);
  expect(
    calls.every(([cmd]) =>
      [
        "gitlab_work_hosts",
        "gitlab_work_accounts",
        "gitlab_work_items",
        "work_repo_page",
      ].includes(cmd),
    ),
  ).toBe(true);
});
it("switches to exact saved Watched queue, drops late custom page and refuses watched paging or mutation", async () => {
  const { result, rerender } = setup();
  let finish: (value: WorkRepoPage) => void = () => undefined;
  nextPage = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  await waitFor(() => expect(result.current.items).toEqual([item(7)]));
  act(() =>
    result.current.loadRepository(
      groupMyWorkByRepository(result.current.items)[0],
    ),
  );
  await waitFor(() =>
    expect(calls.some(([cmd]) => cmd === "work_repo_page")).toBe(true),
  );
  rerender({ ...scope, category: "watched" });
  await waitFor(() => expect(result.current.items).toEqual([item(42)]));
  await act(async () => {
    finish({ items: [item(43)], nextCursor: null });
  });
  act(() =>
    result.current.loadRepository(
      groupMyWorkByRepository(result.current.items)[0],
    ),
  );
  expect(result.current.items).toEqual([item(42)]);
  expect(calls.filter(([cmd]) => cmd === "work_repo_page")).toHaveLength(1);
  expect(calls.filter(([cmd]) => cmd === "gitlab_work_items").at(-1)).toEqual([
    "gitlab_work_items",
    { section: "watched", labels: [], status: "merged", watchedUrls: [watch] },
  ]);
  expect(settings.myWorkWatchedMergeRequests).toEqual([watch]);
  expect(
    calls.some(
      ([cmd]) => cmd.includes("watch_mr") || cmd.includes("todo_done"),
    ),
  ).toBe(false);
});
it("preserves mixed-provider exact account identity with opt-out removing only GitHub cached rows", async () => {
  const enabled = { ...settings, myWorkIncludeGitHub: true };
  const current: Scope = {
    ...scope,
    settings: enabled,
    category: "mine",
    personalScope: "reviewing",
    mrStatus: "open",
    filter: "",
    author: null,
    label: null,
  };
  const { result, rerender } = setup(current);
  await waitFor(() =>
    expect(result.current.items.map((i) => i.provider).sort()).toEqual([
      "github",
      "gitlab",
    ]),
  );
  expect(calls).toContainEqual([
    "github_work_items",
    {
      accounts: [{ host: "github.com", login: "fixture-github" }],
      section: "reviewing",
      status: "open",
    },
  ]);
  expect(calls).toContainEqual([
    "gitlab_work_items",
    { section: "reviewing", labels: [], status: "open", watchedUrls: [] },
  ]);
  const before = calls.filter(([cmd]) => cmd.startsWith("github_")).length;
  rerender({ ...current, settings });
  expect(result.current.items.map((i) => i.provider)).toEqual(["gitlab"]);
  expect(calls.filter(([cmd]) => cmd.startsWith("github_"))).toHaveLength(
    before,
  );
  expect(MY_WORK_READ_CONTRIBUTION.id).toBe("ge.my-work");
  expect(Object.isFrozen(MY_WORK_READ_CONTRIBUTION)).toBe(true);
});
