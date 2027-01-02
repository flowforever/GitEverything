import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  groupMyWorkByRepository,
  mergeMyWorkPages,
} from "@/features/mywork/mywork-utils";
import { useWorkRepoPages } from "@/features/mywork/use-work-repo-pages";
import {
  NO_CUSTOM_WORK_FILTERS,
  workListPresentation,
} from "@/features/mywork/work-categories";
import type { PersonalWorkScope } from "@/lib/git/api/work-paging";
import {
  GITHUB_WORK_KEY,
  useGitHubWorkAccounts,
  useGitHubWorkItems,
} from "@/lib/git/queries/github-work";
import {
  useGitLabWorkAccounts,
  useGitLabWorkCategoryCounts,
  useGitLabWorkHosts,
  useGitLabWorkItems,
  useGitLabWorkTodos,
} from "@/lib/git/queries/gitlab-work";
import type { ForgeProvider } from "@/lib/git/types";
import type {
  MrListStatus,
  WorkCategory,
  WorkQueueId,
} from "@/lib/git/types/gitlab-work";
import type { AppSettings } from "@/lib/settings/api";

const NO_LABELS: string[] = [];

/** Fixed trusted host read provider. No manifest may register new account
 * destinations, replace queries, mutate watch state or run provider writes. */
export const MY_WORK_READ_CONTRIBUTION = Object.freeze({
  id: "ge.my-work",
  contributes: Object.freeze([
    "mywork.personal",
    "mywork.watched",
    "mywork.team",
    "mywork.custom",
    "mywork.mentioned",
    "mywork.todos",
    "mywork.issues",
    "mywork.repoPages",
  ] as const),
  authority: "host-current-account-and-personal-queue-settings" as const,
});

export type MyWorkLeg = {
  provider: ForgeProvider;
  enabled: boolean;
  query: ReturnType<typeof useGitLabWorkItems>;
};

/** A leg has answered only for its current key. Placeholder rows from the
 * previous key can stay visible without claiming that the new query answered. */
export const hasAnswered = (leg: MyWorkLeg) =>
  leg.query.isSuccess && !leg.query.isPlaceholderData;

/** Only the trusted My Work screen supplies current selection and settings.
 * Existing Core query hooks own account/cache identity; the existing pager's
 * generation rejects late responses after any filter/account/queue change. */
export function useMyWorkReadContribution({
  active,
  settings,
  category,
  personalScope,
  mrStatus,
  providerFilter,
  filter,
  author,
  label,
}: {
  active: boolean;
  settings: AppSettings | undefined;
  category: WorkQueueId;
  personalScope: PersonalWorkScope;
  mrStatus: MrListStatus;
  providerFilter: "all" | "github" | "gitlab";
  filter: string;
  author: string | null;
  label: string | null;
}) {
  const queryClient = useQueryClient();
  const [refreshGeneration, setRefreshGeneration] = useState(0);
  // Preserve the existing GitLab host and opt-in GitHub account probes.
  // Disabled providers neither initiate list reads nor contribute cached rows.
  const hosts = useGitLabWorkHosts(active);
  const sources = {
    ...hosts,
    data: hosts.data ? { gitlab: hosts.data.length > 0 } : undefined,
  };
  const gitlabOn = sources.data?.gitlab === true;
  // An opted-out provider never probes accounts or contributes cached results.
  const includeGitHub = settings?.myWorkIncludeGitHub === true;
  const githubAccounts = useGitHubWorkAccounts(active && includeGitHub);
  const githubOn = includeGitHub && (githubAccounts.data?.length ?? 0) > 0;
  const accounts = useGitLabWorkAccounts(active && gitlabOn);
  const teamLabels = settings?.myWorkTeamLabels ?? NO_LABELS;
  const customFilters = settings?.myWorkCustomFilters ?? NO_CUSTOM_WORK_FILTERS;
  const selectedFilter = customFilters.find((filter) => filter.id === category);
  const section =
    selectedFilter || category.startsWith("custom:")
      ? "team"
      : (category as WorkCategory);
  const queueLabels = selectedFilter?.labels ?? teamLabels;
  const watchedUrls = settings?.myWorkWatchedMergeRequests ?? NO_LABELS;
  const categoryCounts = useGitLabWorkCategoryCounts(
    teamLabels,
    mrStatus,
    watchedUrls,
    customFilters,
  );
  const showGitHub = includeGitHub && section === "mine";
  const effectiveProvider = showGitHub && githubOn ? providerFilter : "all";
  // Queue and provider filters constrain reads, not the table's visual
  // schema. Configured sources determine a common heading and column seats
  // for every MR queue; only actual GitLab rows paint GitLab pipeline values.
  const listPresentation = workListPresentation(category, {
    github: githubOn,
    gitlab: gitlabOn,
  });
  const github = useGitHubWorkItems(
    githubAccounts.data ?? [],
    personalScope,
    mrStatus,
    active && githubOn && section === "mine" && effectiveProvider !== "gitlab",
  );
  const githubMine = useGitHubWorkItems(
    githubAccounts.data ?? [],
    "mine",
    mrStatus,
    active && githubOn,
  );
  const ghCount = githubOn ? (githubMine.data?.items.length ?? null) : null;
  const glCount = gitlabOn ? categoryCounts.mine : null;
  const counts: Record<WorkQueueId, number | string | null> = {
    ...categoryCounts,
    mine: githubOn
      ? glCount === null && ghCount === null
        ? null
        : `${Number.parseInt(String(glCount ?? 0), 10) + (ghCount ?? 0)}${(gitlabOn && glCount === null) || ghCount === null || githubMine.data?.truncated || String(glCount).endsWith("+") ? "+" : ""}`
      : glCount,
  };
  const gitlab = useGitLabWorkItems(
    section === "todos" ? "mine" : section === "mine" ? personalScope : section,
    queueLabels,
    active &&
      gitlabOn &&
      category !== "todos" &&
      effectiveProvider !== "github",
    mrStatus,
    watchedUrls,
  );
  const todos = useGitLabWorkTodos(active && gitlabOn && category === "todos");
  const legs: MyWorkLeg[] = [
    {
      provider: "gitlab",
      enabled:
        gitlabOn &&
        effectiveProvider !== "github" &&
        category !== "todos" &&
        (section !== "team" || queueLabels.length > 0),
      query: gitlab,
    },
    {
      provider: "github",
      enabled: githubOn && section === "mine" && effectiveProvider !== "gitlab",
      query: github,
    },
  ];
  const enabledLegs = legs.filter((l) => l.enabled);
  // The legs that actually ANSWERED. Only these may describe what an empty inbox
  // covers: a forge that failed has no reach to claim, and saying otherwise makes
  // a page that is hiding items look complete.
  const answeredLegs = enabledLegs.filter(hasAnswered);
  // Only configured legs contribute rows: a provider the probe has since turned
  // off keeps its cached page, and serving rows nothing can refresh would also
  // leave the combobox pointing at a listbox no branch mounts.
  const page = mergeMyWorkPages(enabledLegs.map((l) => l.query.data));
  const sectionScope =
    section === "todos" ? "mine" : section === "mine" ? personalScope : section;
  const pages = useWorkRepoPages(
    JSON.stringify([
      sectionScope,
      queueLabels,
      watchedUrls,
      mrStatus,
      effectiveProvider,
      includeGitHub,
      accounts.data,
      githubAccounts.data,
      filter,
      author,
      label,
      refreshGeneration,
    ]),
  );
  const items = mergeMyWorkPages([
    page,
    { items: pages.items, truncated: false },
  ]).items;
  function loadRepository(
    group: ReturnType<typeof groupMyWorkByRepository>[number],
  ) {
    if (section === "watched") return;
    const repo = group.repo;
    const account = (
      repo.provider === "github" ? githubAccounts.data : accounts.data
    )?.find((a) => a.host.toLowerCase() === repo.host.toLowerCase());
    void pages.load(group.key, {
      provider: repo.provider,
      host: repo.host,
      repoFullName: repo.repoFullName,
      login: account?.login ?? null,
      section: sectionScope,
      status: mrStatus,
      labels: section === "team" ? [...queueLabels] : [],
      watchedUrls: sectionScope === "mine" ? [...watchedUrls] : [],
      query: filter,
      author,
      label,
      knownUrls: items
        .filter(
          (item) =>
            item.provider === repo.provider &&
            item.host.toLowerCase() === repo.host.toLowerCase() &&
            item.repoFullName === repo.repoFullName,
        )
        .map((item) => item.url),
    });
  }
  // Refetches the sources probe too: a sign-in that landed while the inbox was
  // open only shows up as a newly configured leg.
  function refresh() {
    setRefreshGeneration((current) => current + 1);
    void sources.refetch();
    if (includeGitHub)
      void queryClient.invalidateQueries({ queryKey: GITHUB_WORK_KEY });
    if (gitlabOn) void accounts.refetch();
    void queryClient.invalidateQueries({ queryKey: ["gitlab-work"] });
  }

  return {
    sources,
    gitlabOn,
    githubOn,
    includeGitHub,
    githubAccounts,
    teamLabels,
    customFilters,
    selectedFilter,
    section,
    watchedUrls,
    showGitHub,
    effectiveProvider,
    listPresentation,
    counts,
    todos,
    enabledLegs,
    answeredLegs,
    page,
    pages,
    items,
    loadRepository,
    refresh,
  };
}
