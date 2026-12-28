import { hostForgeRepositoryReads } from "@/lib/extensions/forge-repository-read-adapter";
import { invoke } from "@/lib/tauri/invoke";
import type {
  ForgeProvider,
  ForkPrMatch,
  MyTeams,
  PrBaseDivergence,
  PrHeadRef,
  PrPollInfo,
  RemoteLens,
} from "../types";

// Existing Core API façade: all query/cache/prefetch and user action paths remain.
export type { PrStateFilter } from "@/lib/extensions/forge-repository-read-adapter";
export const forgePrsForBranch = hostForgeRepositoryReads.review.branch;
export const forgePrListCi = hostForgeRepositoryReads.review.listCi;
export const forgePrListMergeability =
  hostForgeRepositoryReads.review.listMergeability;
export const forgePrReviewState = hostForgeRepositoryReads.review.reviewState;
export const forgePrTimeline = hostForgeRepositoryReads.review.timeline;
export const forgePrList = hostForgeRepositoryReads.review.list;
export const forgePrListPage = hostForgeRepositoryReads.review.listPage;
export const forgePrView = hostForgeRepositoryReads.review.details;
export const forgePrMergeability = hostForgeRepositoryReads.review.mergeability;
export const forgePrDiff = hostForgeRepositoryReads.review.diff;
export const forgePrCommitDiff = hostForgeRepositoryReads.review.commitDiff;

/** The teams the viewer belongs to, for the team-review filter's picker. GitHub-only
 *  (`implemented.listFilterTeam`); a token without the team-read scope answers with
 *  `missingScope` rather than failing. */
export const forgeMyTeams = (repoPath: string, lens: RemoteLens) =>
  invoke<MyTeams>("forge_my_teams", { repoPath, lens });

/** The forge's own unified diff for a single commit, independent of any PR/MR.
 *  Reuses `forge_pr_commit_diff` with `number: 0` — `number` is part of the neutral
 *  contract but ignored by every provider (documented in forge/mod.rs), so a
 *  PR-independent commit diff just passes a placeholder. */
export const forgeCommitDiff = (repoPath: string, sha: string) =>
  invoke<string>("forge_pr_commit_diff", { repoPath, number: 0, oid: sha });

/** Whether a commit exists on any remote (the History-tab comment surface gates on
 *  it — you can only comment on a commit the forge already has). */
export const commitOnRemote = (repoPath: string, sha: string) =>
  invoke<boolean>("commit_on_remote", { repoPath, sha });

/** Provider-neutral PR poll for the notification poller + remote pr-sync — the
 *  backend dispatches (GitHub `gh`, GitLab `glab`, Bitbucket HTTP) onto the same
 *  neutral `PrPollInfo`. GitLab/Bitbucket carry no check rollup or review decision
 *  in list responses, so those fields come back empty (a v1 limit); `headSha`
 *  still drives pr-sync. */
export const forgePrPoll = (repoPath: string) =>
  invoke<PrPollInfo[]>("forge_pr_poll", { repoPath });

/** How far a PR's head is ahead of / behind its base. */
export const ghPrBaseDivergence = (
  repoPath: string,
  number: number,
  lens: RemoteLens,
) =>
  invoke<PrBaseDivergence>("gh_pr_base_divergence", { repoPath, number, lens });

/** Where one PR's head branch lives, by number. Targeted rather than a scan of
 *  the poll list, so it answers for a PR outside the poll's window. Takes the
 *  provider explicitly: the inbox asks about repositories it has not opened. */
export const forgePrHeadRef = (
  provider: ForgeProvider,
  repoPath: string,
  number: number,
) => invoke<PrHeadRef>("forge_pr_head_ref", { provider, repoPath, number });

/** The open fork PR whose head `branch` already contains, or null. Advisory —
 *  a forge outage answers null rather than failing. */
export const forgeDetectForkPrForBranch = (repoPath: string, branch: string) =>
  invoke<ForkPrMatch | null>("forge_detect_fork_pr_for_branch", {
    repoPath,
    branch,
  });

/** The name of a remote pointing at `owner/repo` on origin's host, adding one if
 *  needed. Idempotent — returns the same name on a second call. */
export const forgeEnsureForkRemote = (
  repoPath: string,
  owner: string,
  repo: string,
) => invoke<string>("forge_ensure_fork_remote", { repoPath, owner, repo });
