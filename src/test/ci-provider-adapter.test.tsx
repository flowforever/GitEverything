import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  hostCiProviders,
  useCiBranchBadgeContribution,
  useCiRunListsContribution,
  useCiSelectedJobLogsContribution,
  useCiSelectedRunContribution,
  useCiSelectedRunLogsContribution,
} from "@/lib/extensions/ci-provider-adapter";
import type { ForgeProvider, ForgeStatus } from "@/lib/git/types";
import type {
  RunDetail,
  RunFilters,
  Workflow,
  WorkflowRun,
} from "@/lib/github/actions";
import { installTransport } from "@/lib/transport";

const REPO = "/fixture/ci";
const OTHER = "/fixture/other";
const calls: Array<[string, Record<string, unknown> | undefined]> = [];
let failedLog = false;
const run: WorkflowRun = {
  id: 71,
  number: 71,
  displayTitle: "Exact synthetic CI",
  status: "completed",
  conclusion: "failure",
  workflowName: "Checks",
  headBranch: "main",
  event: "push",
  createdAt: "2026-01-01T00:00:00Z",
  startedAt: "",
  updatedAt: "",
  url: "",
  headSha: "a".repeat(40),
  workflowDatabaseId: 9,
  actor: null,
};
const detail: RunDetail = { ...run, jobs: [] };
const workflows: Workflow[] = [
  {
    id: 9,
    name: "Checks",
    path: ".github/workflows/checks.yml",
    state: "active",
  },
];
function status(
  provider: ForgeProvider,
  ready = true,
  implemented = true,
): ForgeStatus {
  return {
    provider,
    installed: true,
    authenticated: ready,
    repo: "team/project",
    host: "fixture.invalid",
    login: "fixture-user",
    capabilities: {} as ForgeStatus["capabilities"],
    implemented: { ci: implemented } as ForgeStatus["implemented"],
  };
}
function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}
function wrapper(q: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={q}>{children}</QueryClientProvider>
  );
}
beforeEach(() => {
  calls.length = 0;
  failedLog = false;
  installTransport({
    invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
      calls.push([command, args]);
      expect([REPO, OTHER]).toContain(args?.repoPath);
      switch (command) {
        case "forge_ci_run_page": {
          expect(args?.limit).toBe(40);
          expect(args?.branch).toBeNull();
          return {
            runs: [{ ...run, id: args?.page === 1 ? 71 : 72 }],
            hasMore: args?.page === 1,
            totalCount: null,
          } as T;
        }
        case "gh_workflow_list":
          return workflows as T;
        case "forge_ci_run_list":
          return [run] as T;
        case "forge_ci_run_view":
          return detail as T;
        case "forge_ci_run_failed_logs":
          if (failedLog) throw new Error("Synthetic logs unavailable");
          return "exact run log" as T;
        case "forge_ci_job_logs":
          return "exact job log" as T;
        case "forge_bb_step_logs":
          return "exact step log" as T;
        default:
          throw new Error("Unexpected synthetic native command " + command);
      }
    },
  });
});

describe("host CI read contributions", () => {
  it("resolves fixed immutable providers and positively ready capability only", () => {
    expect(hostCiProviders.resolve("github").id).toBe("ge.ci.github-actions");
    expect(hostCiProviders.resolve("gitlab").id).toBe("ge.ci.gitlab");
    expect(hostCiProviders.resolve("bitbucket").id).toBe("ge.ci.bitbucket");
    expect(Object.isFrozen(hostCiProviders.resolve("github").contributes)).toBe(
      true,
    );
    expect(() => hostCiProviders.resolve("external.ci")).toThrow();
    expect(() => hostCiProviders.resolve("toString")).toThrow();
    expect(hostCiProviders.scope(undefined).ready).toBe(false);
    expect(hostCiProviders.scope(status("github", false)).ready).toBe(false);
    expect(hostCiProviders.scope(status("gitlab", true, false)).ready).toBe(
      false,
    );
    expect(hostCiProviders.scope(status("github")).workflows).toBe(true);
    expect(hostCiProviders.scope(status("gitlab")).workflows).toBe(false);
    expect(hostCiProviders.scope(status("bitbucket")).workflows).toBe(false);
    expect(calls).toEqual([]);
  });
  it("gates hidden and unavailable list reads, preserves GitHub facets, base glyphs and exact page cache", async () => {
    const q = client();
    type Props = {
      repo: string;
      status: ForgeStatus | undefined;
      active: boolean;
      filters: RunFilters;
      glyphs: boolean;
    };
    const initial: Props = {
      repo: REPO,
      status: status("github"),
      active: false,
      filters: { branch: "main", workflowId: 9 },
      glyphs: true,
    };
    const hook = renderHook(
      (p: Props) =>
        useCiRunListsContribution({
          repoPath: p.repo,
          status: p.status,
          active: p.active,
          filters: p.filters,
          facetFreeFilters: {},
          needsFacetFree: p.glyphs,
        }),
      { wrapper: wrapper(q), initialProps: initial },
    );
    expect(calls).toEqual([]);
    hook.rerender({
      ...initial,
      active: true,
      status: status("github", false),
    });
    expect(calls).toEqual([]);
    hook.rerender({ ...initial, active: true, status: undefined });
    expect(calls).toEqual([]);
    hook.rerender({ ...initial, active: true });
    await waitFor(() =>
      expect(hook.result.current.workflows.data).toEqual(workflows),
    );
    await waitFor(() =>
      expect(hook.result.current.baseRuns.data?.pages[0].runs[0].id).toBe(71),
    );
    await waitFor(() =>
      expect(hook.result.current.runs.data?.pages[0].runs[0].id).toBe(71),
    );
    expect(calls).toHaveLength(3);
    expect(calls).toEqual(
      expect.arrayContaining([
        [
          "forge_ci_run_page",
          { repoPath: REPO, limit: 40, page: 1, branch: null, filters: {} },
        ],
        [
          "forge_ci_run_page",
          {
            repoPath: REPO,
            limit: 40,
            page: 1,
            branch: null,
            filters: { branch: "main", workflowId: 9 },
          },
        ],
        ["gh_workflow_list", { repoPath: REPO }],
      ]),
    );
    await act(async () => {
      await hook.result.current.runs.fetchNextPage();
    });
    await waitFor(() =>
      expect(
        hook.result.current.runs.data?.pages.map((p) => p.runs[0].id),
      ).toEqual([71, 72]),
    );
    expect(calls.at(-1)).toEqual([
      "forge_ci_run_page",
      {
        repoPath: REPO,
        limit: 40,
        page: 2,
        branch: null,
        filters: { branch: "main", workflowId: 9 },
      },
    ]);
    expect(
      q.getQueryData([
        "repo",
        REPO,
        "actions",
        "runs-paged",
        { branch: "main", workflowId: 9 },
      ]),
    ).toMatchObject({ pageParams: [1, 2] });
    hook.rerender({
      ...initial,
      repo: OTHER,
      active: true,
      status: status("gitlab"),
      filters: { branch: "main" },
    });
    await waitFor(() =>
      expect(hook.result.current.runs.data?.pages[0].runs[0].id).toBe(71),
    );
    expect(calls.slice(4)).toEqual([
      [
        "forge_ci_run_page",
        {
          repoPath: OTHER,
          limit: 40,
          page: 1,
          branch: null,
          filters: { branch: "main" },
        },
      ],
    ]);
    expect(hook.result.current.workflows.data).toBeUndefined();
    expect(hook.result.current.baseRuns.data).toBeUndefined();
  });
  it.each(["gitlab", "bitbucket"] as const)(
    "does not read GitHub workflows or facet-free glyphs on %s",
    async (provider) => {
      const q = client();
      const hook = renderHook(
        () =>
          useCiRunListsContribution({
            repoPath: REPO,
            status: status(provider),
            active: true,
            filters: { branch: "main", status: "failure" },
            facetFreeFilters: {},
            needsFacetFree: true,
          }),
        { wrapper: wrapper(q) },
      );
      await waitFor(() =>
        expect(hook.result.current.runs.data?.pages[0].runs).toEqual([run]),
      );
      expect(calls).toEqual([
        [
          "forge_ci_run_page",
          {
            repoPath: REPO,
            limit: 40,
            page: 1,
            branch: null,
            filters: { branch: "main", status: "failure" },
          },
        ],
      ]);
      expect(hook.result.current.workflows.data).toBeUndefined();
      expect(hook.result.current.baseRuns.data).toBeUndefined();
    },
  );
  it("preserves unresolved/off-remote branch badge gating and notifier-vs-latest query identity", async () => {
    const q = client();
    type Props = {
      remote: boolean;
      branch: string | null;
      notify: boolean | undefined;
    };
    const hook = renderHook(
      (p: Props) =>
        useCiBranchBadgeContribution(
          REPO,
          status("gitlab"),
          p.remote,
          p.branch,
          p.notify,
        ),
      {
        wrapper: wrapper(q),
        initialProps: { remote: false, branch: "main", notify: false } as Props,
      },
    );
    expect(calls).toEqual([]);
    hook.rerender({ remote: true, branch: "main", notify: undefined });
    expect(calls).toEqual([]);
    hook.rerender({ remote: true, branch: null, notify: false });
    expect(calls).toEqual([]);
    hook.rerender({ remote: true, branch: "main", notify: false });
    await waitFor(() => expect(hook.result.current.data).toEqual(run));
    expect(calls).toEqual([
      ["forge_ci_run_list", { repoPath: REPO, limit: 1, branch: "main" }],
    ]);
    expect(q.getQueryData(["repo", REPO, "actions", "latest", "main"])).toEqual(
      run,
    );
    hook.rerender({ remote: true, branch: "main", notify: true });
    await waitFor(() =>
      expect(
        q.getQueryData(["repo", REPO, "actions", "notify", "main"]),
      ).toEqual([run]),
    );
    expect(calls.at(-1)).toEqual([
      "forge_ci_run_list",
      { repoPath: REPO, limit: 20, branch: "main" },
    ]);
  });
  it("keeps exact selected run/job IDs, expansion-only logs, separate Bitbucket log refs and retained error", async () => {
    const q = client();
    const id = "9007199254740993";
    type Props = {
      active: boolean;
      expanded: boolean;
      job: { id: string; logRef?: string } | null;
    };
    const hook = renderHook(
      (p: Props) => {
        const detail = useCiSelectedRunContribution(REPO, id, p.active);
        const logs = useCiSelectedRunLogsContribution(REPO, id, p.expanded);
        const job = useCiSelectedJobLogsContribution(REPO, p.job, p.expanded);
        // The actual log notice observes isError in render, even with cached
        // text; observe that property before the failing refetch here too.
        return { detail, logs, job, logError: logs.isError };
      },
      {
        wrapper: wrapper(q),
        initialProps: { active: false, expanded: false, job: { id } } as Props,
      },
    );
    expect(calls).toEqual([]);
    hook.rerender({ active: true, expanded: false, job: { id } });
    await waitFor(() =>
      expect(hook.result.current.detail.data).toEqual(detail),
    );
    expect(calls).toEqual([
      ["forge_ci_run_view", { repoPath: REPO, runId: id }],
    ]);
    hook.rerender({ active: true, expanded: true, job: { id } });
    await waitFor(() =>
      expect(hook.result.current.logs.data).toBe("exact run log"),
    );
    await waitFor(() =>
      expect(hook.result.current.job.data).toBe("exact job log"),
    );
    expect(calls.slice(1)).toEqual(
      expect.arrayContaining([
        ["forge_ci_run_failed_logs", { repoPath: REPO, runId: id }],
        ["forge_ci_job_logs", { repoPath: REPO, jobId: id }],
      ]),
    );
    failedLog = true;
    await act(async () => {
      const result = await hook.result.current.logs.refetch();
      expect(result.isError).toBe(true);
      expect(result.data).toBe("exact run log");
    });
    expect(calls.at(-1)).toEqual([
      "forge_ci_run_failed_logs",
      { repoPath: REPO, runId: id },
    ]);
    await waitFor(() => expect(hook.result.current.logError).toBe(true));
    expect(hook.result.current.logs.data).toBe("exact run log");
    hook.rerender({
      active: true,
      expanded: true,
      job: { id, logRef: "{pipeline}/{step}" },
    });
    await waitFor(() =>
      expect(hook.result.current.job.data).toBe("exact step log"),
    );
    expect(calls.at(-1)).toEqual([
      "forge_bb_step_logs",
      { repoPath: REPO, logRef: "{pipeline}/{step}" },
    ]);
    expect(q.getQueryData(["repo", REPO, "actions", "job", id, "logs"])).toBe(
      "exact job log",
    );
    expect(
      q.getQueryData([
        "repo",
        REPO,
        "actions",
        "job",
        "{pipeline}/{step}",
        "logs",
      ]),
    ).toBe("exact step log");
    expect(
      calls.every(([cmd]) =>
        [
          "forge_ci_run_view",
          "forge_ci_run_failed_logs",
          "forge_ci_job_logs",
          "forge_bb_step_logs",
        ].includes(cmd),
      ),
    ).toBe(true);
  });
});
