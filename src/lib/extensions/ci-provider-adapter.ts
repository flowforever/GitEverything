import { forgeFeatureReady } from "@/lib/git/queries";
import type { ForgeProvider, ForgeStatus } from "@/lib/git/types";
import {
  latestRunMode,
  type RunFilters,
  useJobLogs,
  useLatestRun,
  useRunDetail,
  useRunFailedLogs,
  useWorkflowRunPages,
  useWorkflows,
} from "@/lib/github/actions";

/** Internal fixed read providers. Core owns the repository/account/selected run,
 * Forge detection, credentials and IPC. No manifest can register a runtime,
 * network destination, log command, or CI mutation through these contributions. */
const CI_PROVIDERS = Object.freeze({
  github: Object.freeze({
    id: "ge.ci.github-actions",
    provider: "github",
    contributes: Object.freeze([
      "repo.ci.runs",
      "repo.ci.workflows",
      "repo.ci.branchBadge",
      "repo.ci.selectedRun",
      "repo.ci.logs",
    ] as const),
  }),
  gitlab: Object.freeze({
    id: "ge.ci.gitlab",
    provider: "gitlab",
    contributes: Object.freeze([
      "repo.ci.runs",
      "repo.ci.branchBadge",
      "repo.ci.selectedRun",
      "repo.ci.logs",
    ] as const),
  }),
  bitbucket: Object.freeze({
    id: "ge.ci.bitbucket",
    provider: "bitbucket",
    contributes: Object.freeze([
      "repo.ci.runs",
      "repo.ci.branchBadge",
      "repo.ci.selectedRun",
      "repo.ci.logs",
    ] as const),
  }),
} as const);

function scope(status: ForgeStatus | null | undefined) {
  const provider = status?.provider;
  const registered =
    provider && Object.hasOwn(CI_PROVIDERS, provider)
      ? CI_PROVIDERS[provider]
      : null;
  const ready = registered !== null && forgeFeatureReady(status, "ci");
  return {
    registered,
    ready,
    workflows: ready && registered?.provider === "github",
  };
}

export const hostCiProviders = Object.freeze({
  authority: "host-read-only-forge-ci" as const,
  resolve(provider: ForgeProvider | string) {
    if (!Object.hasOwn(CI_PROVIDERS, provider))
      throw new Error("Unsupported host CI provider");
    return CI_PROVIDERS[provider as ForgeProvider];
  },
  scope,
});

/** Exactly the existing two list observers + workflow glyph catalog. The
 * facet-free observer is only useful on a GitHub workflow drill-in; hidden
 * panels retain cache but don't initiate reads. */
export function useCiRunListsContribution({
  repoPath,
  status,
  active,
  filters,
  facetFreeFilters,
  needsFacetFree,
}: {
  repoPath: string;
  status: ForgeStatus | null | undefined;
  active: boolean;
  filters: RunFilters;
  facetFreeFilters: RunFilters;
  needsFacetFree: boolean;
}) {
  const route = hostCiProviders.scope(status);
  const baseRuns = useWorkflowRunPages(
    repoPath,
    route.workflows && needsFacetFree,
    active,
    facetFreeFilters,
  );
  const runs = useWorkflowRunPages(repoPath, route.ready, active, filters);
  const workflows = useWorkflows(repoPath, active && route.workflows);
  return { baseRuns, runs, workflows };
}

/** Badge and notifier still share exactly the Core query/cache/poll mode. */
export function useCiBranchBadgeContribution(
  repoPath: string,
  status: ForgeStatus | null | undefined,
  onRemote: boolean,
  branch: string | null,
  notifyEnabled: boolean | undefined,
) {
  const route = hostCiProviders.scope(status);
  return useLatestRun(
    repoPath,
    route.ready && onRemote,
    branch,
    latestRunMode(notifyEnabled),
  );
}

/** These are host-selected detail surfaces, not plugin-supplied IDs. Retain
 * the original pre-probe detail read and expanded-only logs: Core's native
 * provider routing authorizes the exact run/job in the current checkout. */
export function useCiSelectedRunContribution(
  repoPath: string,
  runId: number | string | null,
  active: boolean,
) {
  return useRunDetail(repoPath, runId, active);
}

export function useCiSelectedRunLogsContribution(
  repoPath: string,
  runId: number | string | null,
  expanded: boolean,
) {
  return useRunFailedLogs(repoPath, runId, expanded);
}

export function useCiSelectedJobLogsContribution(
  repoPath: string,
  job: { id: string; logRef?: string } | null,
  expanded: boolean,
) {
  return useJobLogs(repoPath, job, expanded);
}
