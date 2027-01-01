import type {
  ForgeStatus,
  PrDetails,
  PrThreadOut,
  ReviewThreadsOut,
} from "@/lib/git/types";

const date = (minutesAgo: number) =>
  new Date(Date.now() - minutesAgo * 60_000).toISOString();

// Match the known read contracts in attachment-pr-view.test.tsx. Every
// non-fixture command is rejected by the caller's offline transport.
export function conversationReads({
  host,
  repoFullName,
  number,
  source,
  url,
  headSha,
  files,
  diff,
  inlineDiscussion = false,
  hierarchy = false,
  localChanges = false,
  reviewCenter = false,
}: {
  host: string;
  repoFullName: string;
  number: number;
  source: string;
  url: string;
  headSha: string;
  files: PrDetails["files"];
  diff: string;
  inlineDiscussion?: boolean;
  hierarchy?: boolean;
  localChanges?: boolean;
  reviewCenter?: boolean;
}) {
  const status: ForgeStatus = {
    provider: "gitlab",
    installed: true,
    authenticated: true,
    repo: repoFullName,
    host,
    login: "alex.lee",
    capabilities: {
      pullRequests: true,
      draftPrs: true,
      issues: true,
      labels: true,
      milestones: true,
      reactions: true,
      discussions: false,
      stars: false,
      ci: true,
      webhooks: false,
      approvals: true,
      securityFindings: false,
    },
    implemented: {
      pullRequests: true,
      issues: false,
      ci: true,
      releases: false,
      insights: false,
      repoActions: false,
      repoSearch: false,
      repoForkByName: false,
      repoStar: false,
      repoReadme: false,
      publish: false,
      issueComment: false,
      issueState: false,
      mrComment: true,
      mrState: true,
      mrApprove: true,
      mrMerge: true,
      mrAutoMerge: true,
      issueLabels: false,
      mrLabels: true,
      issueAssignees: false,
      issueCreate: false,
      mrCreate: false,
      ciRerun: false,
      ciCancel: false,
      ciDispatch: false,
      releaseCreate: false,
      releaseEdit: false,
      mrAssignees: true,
      mrRequestChanges: true,
      mrReviewers: true,
      issueEdit: false,
      mrEdit: true,
      mrCommentEdit: true,
      issueCommentEdit: false,
      issueMilestone: false,
      issueReactions: false,
      mrReactions: true,
      issueLock: false,
      issueTransfer: false,
      issueDelete: false,
      issueConfidential: false,
      issueDueDate: false,
      repoSettings: false,
      ciJobPlay: false,
      ciJobRerun: false,
      timeTracking: false,
      issueLinks: false,
      prTasks: false,
      mrReviewThreads: true,
      mrThreadReply: true,
      mrThreadResolve: true,
      mrThreadCommentEdit: true,
      commitComments: false,
      mrThreadCreate: true,
      mrReviewSubmit: true,
      mrDraftToggle: true,
      forkActivity: false,
      forkCompare: false,
      listFilterMine: false,
      listFilterTeam: false,
      listFilterAuthor: false,
      reviewGrouping: false,
    },
  };
  const comment = (
    id: string,
    author: string,
    body: string,
    minutesAgo: number,
  ): PrThreadOut => ({
    id,
    author,
    authorAvatarUrl: "",
    body,
    date: date(minutesAgo),
    state: "",
    url: `${url}#note_${id}`,
    viewerDidAuthor: author === "alex.lee",
    isMinimized: false,
    minimizedReason: "",
    reviewId: "",
  });
  const user = (name: string) => ({
    id: name,
    label: name,
    avatarUrl: "",
    isBot: false,
  });
  const details: PrDetails = {
    id: String(number),
    number,
    title: "Resolve package sources",
    body: "### Summary\nResolve workspace packages against the source snapshot instead of requiring generated build output.\n\n### Verification\n- Internal packages resolve without a local build.\n- Navigation stays on the selected revision.\n- Existing source maps continue to work.",
    author: "alex.lee",
    authorAvatarUrl: "",
    state: "OPEN",
    isDraft: false,
    baseRefName: "master",
    headRefName: source,
    headRepositoryPath: localChanges ? repoFullName : undefined,
    additions: files.reduce((sum, file) => sum + file.additions, 0),
    deletions: files.reduce((sum, file) => sum + file.deletions, 0),
    url,
    commits: [
      {
        oid: "b".repeat(40),
        headline: "feat: index workspace package sources",
        date: date(54),
        author: "alex.lee",
        messageBody: "Prefer the package's tracked TypeScript entry point.",
      },
      {
        oid: "c".repeat(40),
        headline: "fix: resolve unbuilt ESM package imports",
        date: date(35),
        author: "alex.lee",
        messageBody: "Map declaration output back to source files.",
      },
      {
        oid: headSha,
        headline: "test: cover internal package navigation",
        date: date(11),
        author: "alex.lee",
        messageBody:
          "Add regression tests for package exports and inherited tsconfig.",
      },
    ],
    files,
    reviews: [],
    comments: [
      comment(
        "1001",
        "maya.chen",
        "The workspace fallback is much clearer now. Please keep the original package export mapping when a source entry is unavailable.",
        22,
      ),
      comment(
        "1002",
        "alex.lee",
        "Added the fallback check and a regression test for an unbuilt workspace package.",
        11,
      ),
    ],
    checks: [
      { name: "Frontend tests", status: "SUCCESS" },
      { name: "TypeScript", status: "SUCCESS" },
    ],
    checksUnknown: false,
    checksTruncated: false,
    commentsUnknown: false,
    commentsTruncated: false,
    commitsUnknown: false,
    commitsTruncated: false,
    headSha,
    ...(reviewCenter
      ? {
          gitlabDiffRefs: {
            baseSha: "b".repeat(40),
            startSha: "c".repeat(40),
            headSha,
          },
        }
      : {}),
    filesUnknown: false,
    filesTruncated: false,
    reviewersUnknown: false,
    labels: [{ id: "1", name: "enhancement", color: "4061a0" }],
    assignees: [user("alex.lee")],
    reviewers: [user("maya.chen")],
    completedReviewers: [],
    mergeCommitAllowed: null,
    squashMergeAllowed: null,
    rebaseMergeAllowed: null,
    stack: hierarchy ? { id: "mr-41", position: 2, size: 2 } : undefined,
    stackMembers: hierarchy
      ? [
          {
            number: number - 1,
            title: "Prepare workspace package index",
            state: "open",
            position: 1,
            headRefName: "feat/index",
            baseRefName: "master",
          },
          {
            number,
            title: "Resolve package sources",
            state: "open",
            position: 2,
            headRefName: source,
            baseRefName: "feat/index",
          },
        ]
      : [],
    stackUnknown: false,
    membersUnknown: false,
    mergeability: { state: "mergeable", detail: null },
    viewerCanComment: true,
    viewerCanReact: true,
  };
  const reviewThreads: ReviewThreadsOut = {
    threadsTruncated: false,
    threads:
      inlineDiscussion || hierarchy
        ? [
            {
              id: "fixture-inline-discussion",
              reviewId: "",
              path: files[0].path,
              line: 13,
              startLine: 0,
              side: "new" as const,
              isResolved: false,
              isOutdated: false,
              diffHunk: "",
              comments: [
                comment(
                  "1003",
                  "maya.chen",
                  "Keep this lookup on the selected workspace snapshot.",
                  8,
                ),
                comment(
                  "1004",
                  "alex.lee",
                  "Agreed. This also covers unbuilt internal packages.",
                  3,
                ),
              ],
            },
            ...(hierarchy
              ? [
                  {
                    id: "fixture-next-unresolved",
                    reviewId: "",
                    path: files[0].path,
                    line: 14,
                    startLine: 0,
                    side: "new" as const,
                    isResolved: false,
                    isOutdated: false,
                    diffHunk: "",
                    comments: [
                      comment(
                        "1005",
                        "maya.chen",
                        "Check the next source entry as well.",
                        1,
                      ),
                    ],
                  },
                  {
                    id: "fixture-resolved-discussion",
                    reviewId: "",
                    path: files[0].path,
                    line: 15,
                    startLine: 0,
                    side: "new" as const,
                    isResolved: true,
                    isOutdated: false,
                    diffHunk: "",
                    comments: [
                      comment(
                        "1006",
                        "alex.lee",
                        "This concern was already resolved.",
                        15,
                      ),
                    ],
                  },
                ]
              : []),
          ]
        : [],
  };
  return new Map<string, unknown>([
    ["forge_status", status],
    ["forge_pr_view", details],
    ["forge_pr_diff", diff],
    ["forge_pr_review_threads", reviewThreads],
    ["forge_pr_timeline", []],
    ["forge_pr_reactions", { body: [], comments: {} }],
    ["forge_pr_mergeability", { state: "mergeable", detail: null }],
    [
      "forge_pr_approvals",
      {
        viewerHasApproved: false,
        approvedBy: [],
        approvalsRequired: 1,
        approvalsLeft: 1,
        viewerRequestedChanges: false,
      },
    ],
    [
      "forge_gl_mr_merge_state",
      {
        autoMergeEnabled: false,
        detailedMergeStatus: "mergeable",
        pipelineStatus: "success",
        pipelineUrl: `https://${host}/${repoFullName}/-/pipelines/1`,
      },
    ],
    [
      "forge_repo_write_access",
      {
        canPush: true,
        canTriage: true,
        role: "Developer",
        repo: repoFullName,
        unknownReason: null,
      },
    ],
    [
      "gitlab_work_mr_statuses",
      [{ url, pipelineStatus: "success", approved: false, myReview: null }],
    ],
    ["git_default_branch", "master"],
    ["git_branches", []],
    ["git_remotes", ["origin"]],
    ["git_remote_url", `https://${host}/${repoFullName}.git`],
    ["forge_repo_url", `https://${host}/${repoFullName}`],
    ["git_review_worktree", null],
    ["forge_pr_list_page", { rows: [], capped: false }],
    ["forge_pr_list", []],
    ["forge_issue_list", []],
    [
      "git_status",
      {
        branch: {
          name: "master",
          detached: false,
          oid: headSha,
          upstream: "origin/master",
          ahead: 0,
          behind: 0,
          upstreamGone: false,
          upstreamRemote: "origin",
          upstreamBranch: "master",
          pushNameMismatch: false,
          upstreamIsRemoteDefault: null,
          pushRemote: "origin",
          pushBranch: "master",
        },
        entries: [],
      },
    ],
  ]);
}
