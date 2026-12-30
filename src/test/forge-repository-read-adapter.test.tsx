import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { useShownReviewDiff } from "@/features/pulls/review-refresh";
import { hostForgeRepositoryReads } from "@/lib/extensions/forge-repository-read-adapter";
import * as api from "@/lib/git/api";
import {
  issueDetailsOptions,
  prDetailsOptions,
  repoKeys,
  useIssueDetails,
  useIssueList,
  usePrDetails,
  usePrListCi,
  usePrListPage,
} from "@/lib/git/queries";
import {
  type ExpectedGitLabComparison,
  type IssueDetails,
  type IssueInfo,
  type PrDetails,
  type PrInfo,
  type RemoteLens,
  remoteListFilterKey,
} from "@/lib/git/types";
import { installTransport } from "@/lib/transport";

const GH = "/fixture/github/fork";
const GL = "/fixture/gitlab/project";
const BB = "/fixture/bitbucket/project";
const filter = { assignedToMe: true, labels: ["z", "a"] };
const sha = "a".repeat(40);
const comparison: ExpectedGitLabComparison = {
  headSha: sha,
  targetBranch: "release",
  refs: { baseSha: "b".repeat(40), startSha: "c".repeat(40), headSha: sha },
};
const provenance = (repo: string, lens: RemoteLens) =>
  repo === GH
    ? `https://github.com/${lens === "origin" ? "fork/project" : "parent/project"}`
    : repo === GL
      ? "https://git.example.test/group/project"
      : "https://bitbucket.org/group/project";
const pr = (repo: string, lens: RemoteLens): PrInfo => ({
  number: 42,
  url: `${provenance(repo, lens)}/${repo === GL ? "-/merge_requests" : repo === BB ? "pull-requests" : "pull"}/42`,
  title: `${repo} ${lens} synthetic PR`,
  baseRefName: "release",
  headRefName: "feature",
  isDraft: false,
  state: "OPEN",
  author: { login: "fixture-author" },
  labels: [{ name: "a" }],
  createdAt: "",
  headSha: sha,
});
const prDetail = (repo: string, lens: RemoteLens): PrDetails => ({
  ...pr(repo, lens),
  id: "fixture-pr-id",
  body: "Synthetic detail",
  author: "fixture-author",
  authorAvatarUrl: "",
  additions: 1,
  deletions: 0,
  commits: [],
  files: [{ path: "src/a.ts", additions: 1, deletions: 0 }],
  reviews: [],
  comments: [],
  checks: [],
  checksUnknown: repo === GL,
  checksTruncated: false,
  commentsUnknown: false,
  commentsTruncated: false,
  commitsUnknown: false,
  commitsTruncated: false,
  filesUnknown: repo === GL,
  filesTruncated: repo === GL,
  reviewersUnknown: false,
  labels: [],
  assignees: [],
  reviewers: [],
  completedReviewers: [],
  mergeCommitAllowed: null,
  squashMergeAllowed: null,
  rebaseMergeAllowed: null,
  stackMembers: [],
  stackUnknown: false,
  membersUnknown: false,
  ...(repo === GL ? { gitlabDiffRefs: comparison.refs } : {}),
});
const issue = (repo: string, lens: RemoteLens): IssueInfo => ({
  number: 42,
  title: `${repo} ${lens} issue`,
  url: `${provenance(repo, lens)}/issues/42`,
  state: "OPEN",
  createdAt: "",
  updatedAt: "",
  author: { login: "fixture-author" },
  labels: [],
});
const issueDetail = (repo: string, lens: RemoteLens): IssueDetails => ({
  ...issue(repo, lens),
  id: "fixture-issue-id",
  body: "Synthetic issue",
  author: "fixture-author",
  authorAvatarUrl: "",
  assignees: [],
  milestone: null,
  issueType: null,
  isPinned: false,
  locked: false,
  lockUnknown: false,
  activeLockReason: null,
  confidential: false,
  dueDate: null,
  comments: [],
  labels: [],
});
const calls: Array<[string, Record<string, unknown> | undefined]> = [];
let held: Promise<PrDetails> | undefined;
let denied = false;
beforeEach(() => {
  calls.length = 0;
  held = undefined;
  denied = false;
  installTransport({
    async invoke<T>(command: string, args?: Record<string, unknown>) {
      calls.push([command, args]);
      const repo = String(args?.repoPath);
      const lens = (args?.lens ?? "origin") as RemoteLens;
      switch (command) {
        case "forge_prs_for_branch":
        case "forge_pr_list":
          return [pr(repo, lens)] as T;
        case "forge_pr_list_mergeability":
          return { 42: "checking" } as T;
        case "forge_pr_review_state":
          return { entries: {}, truncated: true } as T;
        case "forge_pr_mergeability":
          return { state: "unavailable", detail: null } as T;
        case "forge_pr_timeline":
        case "forge_issue_timeline":
          return [] as T;
        case "forge_pr_commit_diff":
          return "synthetic sha-addressed diff" as T;
        case "forge_pr_list_page":
          return { rows: [pr(repo, lens)], capped: repo === GL } as T;
        case "forge_pr_view":
          return (
            repo === GH && lens === "upstream" && held
              ? await held
              : prDetail(repo, lens)
          ) as T;
        case "forge_pr_diff":
          return `patch:${repo}:${lens}:${JSON.stringify(args?.expectedComparison ?? null)}` as T;
        case "forge_pr_list_ci":
          return [{ number: 42, ciStatus: "pending" }] as T;
        case "forge_issue_list":
          if (repo === BB)
            throw {
              kind: "issuesDisabled",
              message: "Fixture unsupported issues",
            };
          return [issue(repo, lens)] as T;
        case "forge_issue_view":
          if (denied) throw { kind: "gh", message: "Fixture denied" };
          return issueDetail(repo, lens) as T;
        default:
          throw new Error(`Unexpected fixture read: ${command}`);
      }
    },
  });
});
function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

it("retains exact provider-neutral PR page horizon, filter, checkout identity and Bitbucket SHA-keyed CI", async () => {
  const { client, wrapper } = setup();
  const { result, rerender } = renderHook(
    ({
      repo,
      lens,
      limit,
    }: {
      repo: string;
      lens: RemoteLens;
      limit: number;
    }) => {
      const page = usePrListPage(repo, true, "open", limit, lens, filter);
      const ci = usePrListCi(
        repo,
        page.isSuccess && !page.isPlaceholderData,
        "open",
        limit,
        page.data?.rows,
        lens,
      );
      return { page, ci };
    },
    { wrapper, initialProps: { repo: GH, lens: "upstream", limit: 50 } },
  );
  await waitFor(() =>
    expect(result.current.page.data?.rows).toEqual([pr(GH, "upstream")]),
  );
  await waitFor(() => expect(result.current.ci.data?.get(42)).toBe("pending"));
  rerender({ repo: GL, lens: "origin", limit: 200 });
  await waitFor(() =>
    expect(result.current.page.data).toEqual({
      rows: [pr(GL, "origin")],
      capped: true,
    }),
  );
  await waitFor(() =>
    expect(calls).toContainEqual([
      "forge_pr_list_ci",
      {
        repoPath: GL,
        prs: [{ number: 42, headSha: sha }],
        sampleUrl: pr(GL, "origin").url,
      },
    ]),
  );
  rerender({ repo: BB, lens: "origin", limit: 50 });
  await waitFor(() =>
    expect(result.current.page.data).toEqual({
      rows: [pr(BB, "origin")],
      capped: false,
    }),
  );
  await waitFor(() =>
    expect(calls).toContainEqual([
      "forge_pr_list_ci",
      {
        repoPath: BB,
        prs: [{ number: 42, headSha: sha }],
        sampleUrl: pr(BB, "origin").url,
      },
    ]),
  );
  expect(calls.filter(([cmd]) => cmd === "forge_pr_list_page")).toEqual([
    [
      "forge_pr_list_page",
      { repoPath: GH, state: "open", limit: 50, lens: "upstream", filter },
    ],
    [
      "forge_pr_list_page",
      { repoPath: GL, state: "open", limit: 200, lens: "origin", filter },
    ],
    [
      "forge_pr_list_page",
      { repoPath: BB, state: "open", limit: 50, lens: "origin", filter },
    ],
  ]);
  expect(
    client.getQueryData([
      ...repoKeys.prList(GL),
      "origin",
      "open",
      200,
      remoteListFilterKey(filter),
      "page",
    ]),
  ).toEqual({ rows: [pr(GL, "origin")], capped: true });
});

it("shares prefetch/detail keys and never uses cross-lens placeholder or a moving GitLab patch for accepted revision", async () => {
  const { client, wrapper } = setup();
  await client.prefetchQuery(prDetailsOptions(GH, 42, "origin"));
  let finish: (value: PrDetails) => void = () => undefined;
  held = new Promise((resolve) => {
    finish = resolve;
  });
  const { result, rerender } = renderHook(
    ({
      repo,
      lens,
      expected,
    }: {
      repo: string;
      lens: RemoteLens;
      expected?: ExpectedGitLabComparison;
    }) => ({
      details: usePrDetails(repo, 42, lens),
      diff: useShownReviewDiff(repo, 42, lens, expected, true),
    }),
    { wrapper, initialProps: { repo: GH, lens: "origin" } },
  );
  await waitFor(() =>
    expect(result.current.details.data).toEqual(prDetail(GH, "origin")),
  );
  await waitFor(() =>
    expect(calls).toContainEqual([
      "forge_pr_diff",
      { repoPath: GH, number: 42, lens: "origin" },
    ]),
  );
  expect(calls.filter(([cmd]) => cmd === "forge_pr_view")).toHaveLength(1);
  rerender({ repo: GH, lens: "upstream" });
  expect(result.current.details.data).toBeUndefined();
  await act(async () => {
    finish(prDetail(GH, "upstream"));
  });
  await waitFor(() =>
    expect(result.current.details.data).toEqual(prDetail(GH, "upstream")),
  );
  rerender({ repo: GL, lens: "origin", expected: comparison });
  await waitFor(() =>
    expect(result.current.details.data).toEqual(prDetail(GL, "origin")),
  );
  await waitFor(() =>
    expect(result.current.diff.data).toBe(
      `patch:${GL}:origin:${JSON.stringify(comparison)}`,
    ),
  );
  expect(calls).toContainEqual([
    "forge_pr_diff",
    {
      repoPath: GL,
      number: 42,
      lens: "origin",
      expectedComparison: comparison,
    },
  ]);
  expect(
    calls.filter(
      ([cmd, args]) => cmd === "forge_pr_diff" && args?.repoPath === GL,
    ),
  ).toHaveLength(1);
  expect(
    client.getQueryData([
      "repo",
      GL,
      "pr",
      "origin",
      42,
      "diff-revision",
      comparison,
    ]),
  ).toBe(result.current.diff.data);
});

it("keeps issue lens/prefetch data exact, typed server refusal and unsupported provider without fallback write", async () => {
  const { client, wrapper } = setup();
  await client.prefetchQuery(issueDetailsOptions(GH, 42, "origin"));
  const { result, rerender } = renderHook(
    ({ repo, lens }: { repo: string; lens: RemoteLens }) => ({
      list: useIssueList(repo, true, "open", 50, lens, filter),
      detail: useIssueDetails(repo, repo === BB ? null : 42, lens),
    }),
    { wrapper, initialProps: { repo: GH, lens: "origin" } },
  );
  await waitFor(() =>
    expect(result.current.detail.data).toEqual(issueDetail(GH, "origin")),
  );
  await waitFor(() =>
    expect(result.current.list.data).toEqual([issue(GH, "origin")]),
  );
  expect(calls.filter(([cmd]) => cmd === "forge_issue_view")).toHaveLength(1);
  denied = true;
  rerender({ repo: GH, lens: "upstream" });
  expect(result.current.detail.data).toBeUndefined();
  await waitFor(() =>
    expect(result.current.detail.error).toEqual({
      kind: "gh",
      message: "Fixture denied",
    }),
  );
  denied = false;
  rerender({ repo: GL, lens: "origin" });
  await waitFor(() =>
    expect(result.current.detail.data).toEqual(issueDetail(GL, "origin")),
  );
  rerender({ repo: BB, lens: "origin" });
  await waitFor(() =>
    expect(result.current.list.error).toEqual({
      kind: "issuesDisabled",
      message: "Fixture unsupported issues",
    }),
  );
  expect(result.current.detail.data).toBeUndefined();
  expect(
    calls.filter(
      ([cmd, args]) => cmd === "forge_issue_list" && args?.repoPath === BB,
    ),
  ).toHaveLength(1);
  expect(
    calls.every(
      ([cmd]) => cmd === "forge_issue_list" || cmd === "forge_issue_view",
    ),
  ).toBe(true);
  expect(api.forgePrListPage).toBe(hostForgeRepositoryReads.review.listPage);
  expect(api.forgePrDiff).toBe(hostForgeRepositoryReads.review.diff);
  expect(api.forgeIssueList).toBe(hostForgeRepositoryReads.issue.list);
  expect(api.forgeIssueView).toBe(hostForgeRepositoryReads.issue.details);
  expect(Object.isFrozen(hostForgeRepositoryReads.review)).toBe(true);
  expect(Object.isFrozen(hostForgeRepositoryReads.issue)).toBe(true);
});

it("keeps every auxiliary read on its exact legacy native command without an alternate provider or write", async () => {
  expect(await api.forgePrsForBranch(GH, "feature", "upstream")).toEqual([
    pr(GH, "upstream"),
  ]);
  expect(await api.forgePrList(GL, "merged", 200, "origin", filter)).toEqual([
    pr(GL, "origin"),
  ]);
  expect(
    await api.forgePrListMergeability(GH, "open", 50, "upstream", filter),
  ).toEqual({ 42: "checking" });
  expect(
    await api.forgePrReviewState(GH, "open", 50, "upstream", filter),
  ).toEqual({ entries: {}, truncated: true });
  expect(await api.forgePrMergeability(BB, 42, "origin")).toEqual({
    state: "unavailable",
    detail: null,
  });
  expect(await api.forgePrTimeline(GL, 42, "origin")).toEqual([]);
  expect(await api.forgePrCommitDiff(GL, 42, sha)).toBe(
    "synthetic sha-addressed diff",
  );
  expect(await api.forgeIssueTimeline(GH, 42, "upstream")).toEqual([]);
  expect(calls).toEqual([
    [
      "forge_prs_for_branch",
      { repoPath: GH, head: "feature", lens: "upstream" },
    ],
    [
      "forge_pr_list",
      { repoPath: GL, state: "merged", limit: 200, lens: "origin", filter },
    ],
    [
      "forge_pr_list_mergeability",
      { repoPath: GH, state: "open", limit: 50, lens: "upstream", filter },
    ],
    [
      "forge_pr_review_state",
      { repoPath: GH, state: "open", limit: 50, lens: "upstream", filter },
    ],
    ["forge_pr_mergeability", { repoPath: BB, number: 42, lens: "origin" }],
    ["forge_pr_timeline", { repoPath: GL, number: 42, lens: "origin" }],
    ["forge_pr_commit_diff", { repoPath: GL, number: 42, oid: sha }],
    ["forge_issue_timeline", { repoPath: GH, number: 42, lens: "upstream" }],
  ]);
});
