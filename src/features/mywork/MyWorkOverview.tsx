import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useActiveAgentEdits } from "@/features/agent-progress/activity";
import {
  repositorySections,
  useRecentRepositoryActivity,
} from "@/features/repository/repository-activity";
import { listedWorktrees } from "@/features/welcome/recent-worktrees";
import { recordDiagnostic } from "@/lib/diagnostics";
import type { WorkAccount } from "@/lib/git/api/work-paging";
import { normPath } from "@/lib/git/path";
import { useGitHubWorkItems } from "@/lib/git/queries/github-work";
import { useGitLabWorkItems } from "@/lib/git/queries/gitlab-work";
import {
  USER_WORKTREES_STALE_TIME,
  userWorktreesPeekOptions,
} from "@/lib/git/queries/worktrees";
import type { WorkQueueId } from "@/lib/git/types/gitlab-work";
import { useT } from "@/lib/i18n/runtime";
import { queryClient as desktopClient } from "@/lib/query-client";
import type { RecentRepo } from "@/lib/settings/api";
import { cn } from "@/lib/utils";

type PersonalScope = "mine" | "assigned" | "reviewing" | "authored";
const SCOPES = [
  ["mine", "All my work"],
  ["assigned", "Assigned to me"],
  ["reviewing", "Reviewing"],
  ["authored", "My MRs"],
  ["team", "Team"],
] as const;
const NO_LABELS: string[] = [];

function SummaryCard({
  label,
  count,
  description,
  accent,
}: {
  label: string;
  count: string;
  description: string;
  accent?: boolean;
}) {
  return (
    <section className="ge-overview-card">
      <h2>{label}</h2>
      <div className="ge-overview-card-main">
        <strong className={accent ? "text-primary" : undefined}>{count}</strong>
        <span>{description}</span>
      </div>
    </section>
  );
}

export function MyWorkOverview({
  active,
  gitlabOn,
  githubOn,
  githubAccounts,
  recents,
  aiEnabled,
  personalScope,
  category,
  onScope,
  onTeam,
}: {
  active: boolean;
  gitlabOn: boolean;
  githubOn: boolean;
  githubAccounts: readonly WorkAccount[];
  recents: readonly RecentRepo[];
  aiEnabled: boolean;
  personalScope: PersonalScope;
  category: WorkQueueId;
  onScope: (scope: PersonalScope) => void;
  onTeam: () => void;
}) {
  const t = useT();
  const client = useQueryClient();
  const reviewing = useGitLabWorkItems(
    "reviewing",
    NO_LABELS,
    active && gitlabOn,
    "open",
  );
  const authored = useGitLabWorkItems(
    "authored",
    NO_LABELS,
    active && gitlabOn,
    "open",
  );
  const githubReviewing = useGitHubWorkItems(
    githubAccounts,
    "reviewing",
    "open",
    active && githubOn,
  );
  const githubAuthored = useGitHubWorkItems(
    githubAccounts,
    "authored",
    "open",
    active && githubOn,
  );
  const activity = useRecentRepositoryActivity(active && aiEnabled);
  const activeSessions = useActiveAgentEdits(active && aiEnabled);
  const repoList = [
    ...new Map(recents.map((repo) => [normPath(repo.path), repo])).values(),
  ];
  const reads = useQueries({
    queries: repoList.map((repo) => ({
      ...userWorktreesPeekOptions(repo.path),
      staleTime: USER_WORKTREES_STALE_TIME,
      enabled: active,
      retry: false,
    })),
  });
  const known = listedWorktrees(
    repoList.map((repo, i) => ({ repo, worktrees: reads[i].data ?? [] })),
  );
  const readComplete = reads.every((r) => r.isSuccess);
  const readCount = reads.filter((r) => r.isSuccess).length;
  const readFailed = reads.some((r) => r.isError);
  const readPending = reads.some((r) => r.isPending);
  useEffect(() => {
    if (!active) return;
    if (readPending) recordDiagnostic("work_overview_worktrees_started");
    else if (readFailed) recordDiagnostic("work_overview_worktrees_partial");
    else recordDiagnostic("work_overview_worktrees_loaded");
  }, [active, readPending, readFailed]);
  const activityKnown =
    aiEnabled &&
    client.getQueryState(["agent-progress", "recent-repositories"])?.status ===
      "success";
  const sessionsKnown =
    aiEnabled &&
    desktopClient.getQueryState(["agent-progress", "active"])?.status ===
      "success";
  const recent = repositorySections(repoList, activity, Date.now()).recent
    .length;
  const sessionCount = new Set(
    activeSessions
      .filter((e) => e.status !== "ended")
      .map((event) => event.sessionId),
  ).size;
  const count = (result: typeof reviewing, gh: typeof githubReviewing) => {
    const reads = [...(gitlabOn ? [result] : []), ...(githubOn ? [gh] : [])];
    const ready = reads.filter(
      (read) => read.isSuccess && !read.isPlaceholderData,
    );
    if (!ready.length) return "—";
    return `${ready.reduce((sum, read) => sum + (read.data?.items.length ?? 0), 0)}${ready.length !== reads.length || ready.some((read) => read.data?.truncated) ? "+" : ""}`;
  };
  const select = (scope: PersonalScope | "team") => {
    recordDiagnostic("work_overview_scope_started");
    if (scope === "team") onTeam();
    else onScope(scope);
    recordDiagnostic("work_overview_scope_requested");
  };
  return (
    <div className="ge-work-overview" data-workspace-toolbar-align="">
      <div className="ge-overview-grid">
        <SummaryCard
          label={t("Review requests")}
          count={count(reviewing, githubReviewing)}
          description={t("Assigned as reviewer")}
          accent
        />
        <SummaryCard
          label={t("Your merge requests")}
          count={count(authored, githubAuthored)}
          description={t("Open merge requests")}
        />
        <SummaryCard
          label={t("Recently active")}
          count={activityKnown ? String(recent) : "—"}
          description={
            aiEnabled
              ? sessionsKnown
                ? `${sessionCount} ${t("AI sessions")}`
                : t("Agent status unavailable")
              : t("AI features hidden")
          }
        />
        <SummaryCard
          label={t("Worktrees")}
          count={
            readComplete
              ? String(known.length)
              : readCount
                ? `${known.length}+`
                : "—"
          }
          description={t("Linked worktrees")}
        />
      </div>
      <div
        className="ge-work-overview-scopes"
        role="group"
        aria-label={t("Personal merge request scope")}
      >
        {SCOPES.map(([scope, label]) => (
          <button
            type="button"
            key={scope}
            className={cn(
              "ge-overview-scope",
              ((category === "mine" && personalScope === scope) ||
                (category === "team" && scope === "team")) &&
                "is-current",
            )}
            aria-pressed={
              (category === "mine" && personalScope === scope) ||
              (category === "team" && scope === "team")
            }
            onClick={() => select(scope)}
          >
            {t(label)}
          </button>
        ))}
      </div>
    </div>
  );
}
