import type {
  ExpectedGitLabComparison,
  ForgeTimelineEvent,
  IssueDetails,
  IssueInfo,
  PrCiStatus,
  PrDetails,
  PrInfo,
  PrListPage,
  PrMergeability,
  PrMergeabilityState,
  RemoteLens,
  RemoteListFilter,
  ReviewStatePage,
} from "@/lib/git/types";
import { invoke } from "@/lib/tauri/invoke";

/** Open PRs/MRs whose head is `head` — the ComparePanel duplicate probe. */
const forgePrsForBranch = (repoPath: string, head: string, lens: RemoteLens) =>
  invoke<PrInfo[]>("forge_prs_for_branch", { repoPath, head, lens });

export type PrStateFilter = "open" | "closed" | "merged" | "unmerged";

/** The CI rollup for a PR-list page, keyed by number (provider-neutral). `prs` carries
 *  each row's number plus head SHA (the Bitbucket arm needs the SHA). `sampleUrl` is any
 *  PR html url from the same page and is load-bearing for forks: it fixes which repo the
 *  numbers belong to when the list resolves to the parent while origin points at the
 *  fork. */
const forgePrListCi = (
  repoPath: string,
  prs: { number: number; headSha: string }[],
  sampleUrl: string,
) => invoke<PrCiStatus[]>("forge_pr_list_ci", { repoPath, prs, sampleUrl });

/** Mergeability for a PR-list page, keyed by number — the sibling of
 *  {@link forgePrListCi}. Unlike the CI rollup it takes no row list: the backend
 *  re-queries the page from these same filter args, so only the filters cross the
 *  wire. Only rows the provider can answer for appear in the record. */
const forgePrListMergeability = (
  repoPath: string,
  state: PrStateFilter,
  limit: number | undefined,
  lens: RemoteLens,
  filter: RemoteListFilter | null = null,
) =>
  invoke<Record<number, PrMergeabilityState>>("forge_pr_list_mergeability", {
    repoPath,
    state,
    limit,
    lens,
    filter,
  });

/** The viewer's review state for a PR-list page, keyed by number — the review-state
 *  grouping. Like {@link forgePrListMergeability} it takes no row list: the backend
 *  re-queries the page from these same filter args. Numbers the backend couldn't
 *  answer for are absent from `entries` — never defaulted to "not reviewed". */
const forgePrReviewState = (
  repoPath: string,
  state: PrStateFilter,
  limit: number | undefined,
  lens: RemoteLens,
  filter: RemoteListFilter | null,
) =>
  invoke<ReviewStatePage>("forge_pr_review_state", {
    repoPath,
    state,
    limit,
    lens,
    filter,
  });

/** A PR's activity timeline (force-pushes, label changes, review requests, state
 *  changes, approvals) for the Conversation tab. Provider-neutral — the backend
 *  dispatches per provider (GitHub `gh`, GitLab `glab`, Bitbucket HTTP). */
const forgePrTimeline = (repoPath: string, number: number, lens: RemoteLens) =>
  invoke<ForgeTimelineEvent[]>("forge_pr_timeline", { repoPath, number, lens });

// Provider-neutral merge/pull request reads — the backend resolves the repo's provider
// and dispatches, returning the same neutral `PrInfo`/`PrDetails` shapes. Neutral
// `forge*` wrappers cover the writes in pr-actions.ts, pr-reviews.ts and
// pr-write.ts; a few paths stay GitHub-only — comment hide/unhide,
// update-branch, base-divergence, and PR checkout.
const forgePrList = (
  repoPath: string,
  state: PrStateFilter,
  limit: number | undefined,
  lens: RemoteLens,
  filter: RemoteListFilter | null = null,
) =>
  invoke<PrInfo[]>("forge_pr_list", { repoPath, state, limit, lens, filter });

/** `forgePrList` plus the read's horizon flag (`PrListPage.capped`). */
const forgePrListPage = (
  repoPath: string,
  state: PrStateFilter,
  limit: number | undefined,
  lens: RemoteLens,
  filter: RemoteListFilter | null = null,
  discussionSources = false,
) =>
  invoke<PrListPage>("forge_pr_list_page", {
    repoPath,
    state,
    limit,
    lens,
    filter,
    ...(discussionSources ? { discussionSources: true } : {}),
  });

const forgePrView = (repoPath: string, number: number, lens: RemoteLens) =>
  invoke<PrDetails>("forge_pr_view", { repoPath, number, lens });

/** A single PR's mergeability against its base. GitHub computes this asynchronously
 *  and this read PRIMES that computation, so a "checking" result means poll again;
 *  non-open PRs (and Bitbucket) answer "unavailable". */
const forgePrMergeability = (
  repoPath: string,
  number: number,
  lens: RemoteLens,
) =>
  invoke<PrMergeability>("forge_pr_mergeability", { repoPath, number, lens });

const forgePrDiff = (
  repoPath: string,
  number: number,
  lens: RemoteLens,
  expectedComparison?: ExpectedGitLabComparison,
) =>
  invoke<string>("forge_pr_diff", {
    repoPath,
    number,
    lens,
    ...(expectedComparison ? { expectedComparison } : {}),
  });

/** The unified diff for a single commit of a PR/MR (per-commit review view). */
const forgePrCommitDiff = (repoPath: string, number: number, oid: string) =>
  invoke<string>("forge_pr_commit_diff", { repoPath, number, oid });

/** An issue's activity timeline (labels, assignment, milestones, cross-references,
 *  state changes) for the issue view. Provider-neutral — the backend dispatches
 *  (GitHub GraphQL, GitLab resource events + system notes; Bitbucket issues are
 *  unsupported). */
const forgeIssueTimeline = (
  repoPath: string,
  number: number,
  lens: RemoteLens,
) =>
  invoke<ForgeTimelineEvent[]>("forge_issue_timeline", {
    repoPath,
    number,
    lens,
  });

export type IssueStateFilter = "open" | "closed";

// Provider-neutral issue reads — the backend resolves the repo's provider and
// dispatches, returning the same neutral `IssueInfo`/`IssueDetails` shapes. Most writes
// are neutral too; the GitHub-only ones keep their `gh_issue_*` names (pin/unpin, issue
// type, sub-issues/dependencies, linked branch) — trust the prefix, not this list.
const forgeIssueList = (
  repoPath: string,
  state: IssueStateFilter,
  limit: number | undefined,
  lens: RemoteLens,
  filter: RemoteListFilter | null = null,
) =>
  invoke<IssueInfo[]>("forge_issue_list", {
    repoPath,
    state,
    limit,
    lens,
    filter,
  });

const forgeIssueView = (repoPath: string, number: number, lens: RemoteLens) =>
  invoke<IssueDetails>("forge_issue_view", { repoPath, number, lens });

/** Fixed host repository forge read surface. The caller supplies the actual
 * Core checkout and lens; the existing native forge dispatcher resolves the
 * provider and authentication. No third-party manifest can choose a provider,
 * account, network destination, callback, generic command or write action. */
export const hostForgeRepositoryReads = Object.freeze({
  id: "ge.forge.repository-reads",
  authority: "host-resolved-repository-and-lens" as const,
  contributes: Object.freeze([
    "repo.pullRequests",
    "repo.pullRequestMetadata",
    "review.details",
    "review.diff",
    "review.timeline",
    "repo.issues",
    "issue.details",
    "issue.timeline",
  ] as const),
  review: Object.freeze({
    branch: forgePrsForBranch,
    listCi: forgePrListCi,
    listMergeability: forgePrListMergeability,
    reviewState: forgePrReviewState,
    timeline: forgePrTimeline,
    list: forgePrList,
    listPage: forgePrListPage,
    details: forgePrView,
    mergeability: forgePrMergeability,
    diff: forgePrDiff,
    commitDiff: forgePrCommitDiff,
  }),
  issue: Object.freeze({
    timeline: forgeIssueTimeline,
    list: forgeIssueList,
    details: forgeIssueView,
  }),
});
