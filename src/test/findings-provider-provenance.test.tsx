import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { FindingDetailView } from "@/features/security-findings/FindingDetailView";
import { FindingsPanel } from "@/features/security-findings/FindingsPanel";
import type { BbFindingsOut } from "@/lib/bitbucket/security-findings";
import { repoKeys } from "@/lib/git/queries";
import type { ForgeStatus } from "@/lib/git/types";
import type { GlFindingsOut } from "@/lib/gitlab/security-findings";
import { useUiStore } from "@/lib/stores/ui";
import { getTransport, installTransport } from "@/lib/transport";

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(async () => undefined),
}));

const github = "/fixture/github/same";
const bitbucket = "/fixture/bitbucket/same";
const gitlab = "/fixture/gitlab/same";
const sha = "1234567890abcdef".repeat(2) + "12345678";
const categories = {
  availability: "available" as const,
  detail: null,
  findings: [],
  truncated: false,
};
const gl: GlFindingsOut = {
  pipelineState: "found",
  pipeline: {
    id: 118,
    iid: 8,
    status: "failed",
    sha,
    ref: "main",
    webUrl: "https://gitlab.example.test/team/same/-/pipelines/118",
    createdAt: "2026-01-01T00:00:00Z",
    finishedAt: null,
  },
  requestedRef: "topic",
  usedFallback: true,
  fallbackRef: "main",
  defaultRef: "main",
  projectWebUrl: "https://gitlab.example.test/team/same",
  sast: {
    ...categories,
    availability: "forbidden",
    detail: "Synthetic GitLab artifact denied",
  },
  secretDetection: {
    ...categories,
    availability: "expired",
    detail: "Synthetic GitLab artifact expired",
  },
  codeQuality: categories,
};
const bb: BbFindingsOut = {
  availability: "available",
  detail: "Synthetic partial Code Insights walk",
  requestedRef: "topic",
  usedFallback: true,
  fallbackRef: "main",
  defaultRef: "main",
  commitSha: sha,
  commitWebUrl: null,
  truncated: false,
  reports: [
    {
      uuid: "synthetic-report",
      externalId: null,
      title: "Synthetic failed scanner",
      details: null,
      reportType: "SECURITY",
      reporter: null,
      result: "FAILED",
      link: null,
      createdOn: null,
      data: [],
      annotations: [],
      annotationsTruncated: false,
      annotationsUnreadable: true,
    },
  ],
};
function status(provider: "github" | "gitlab" | "bitbucket"): ForgeStatus {
  return {
    provider,
    installed: true,
    authenticated: true,
    repo: "team/same",
    host: `${provider}.example.test`,
    login: "synthetic-user",
    capabilities: { securityFindings: true },
    implemented: {},
  } as ForgeStatus;
}

describe("Findings real query and provider provenance", () => {
  let client: QueryClient;
  let original: ReturnType<typeof getTransport>;
  let calls: Array<{ cmd: string; args: Record<string, unknown> | undefined }>;
  let releaseGitHub: (() => void) | undefined;
  let oldLimits: ReturnType<typeof useUiStore.getState>["findingsLimits"];
  let bbPage: ((limit: number) => BbFindingsOut) | undefined;
  let glReply = gl;
  beforeEach(() => {
    original = getTransport();
    oldLimits = useUiStore.getState().findingsLimits;
    bbPage = undefined;
    glReply = gl;
    vi.mocked(openUrl).mockClear();
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    for (const [repo, provider] of [
      [github, "github"],
      [gitlab, "gitlab"],
      [bitbucket, "bitbucket"],
    ] as const) {
      client.setQueryData(["repo", repo, "forge-status"], status(provider));
    }
    calls = [];
    installTransport({
      async invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
        calls.push({ cmd, args });
        if (args?.repoPath === github) {
          const common = { detail: null, truncated: false };
          if (cmd === "gh_dependabot_alerts") {
            await new Promise<void>((resolve) => {
              releaseGitHub = resolve;
            });
            return { ...common, availability: "forbidden", alerts: [] } as T;
          }
          if (cmd === "gh_code_scanning_alerts")
            return {
              ...common,
              availability: "indeterminate",
              alerts: [],
            } as T;
          if (cmd === "gh_secret_scanning_alerts")
            return { ...common, availability: "noResultsYet", alerts: [] } as T;
          if (cmd === "gh_repo_advisories")
            return {
              ...common,
              availability: "notEnabled",
              advisories: [],
            } as T;
        }
        if (args?.repoPath === gitlab && cmd === "forge_gl_pipeline_findings")
          return glReply as T;
        if (args?.repoPath === bitbucket && cmd === "forge_bb_commit_findings")
          return (bbPage ? bbPage(Number(args.limit)) : bb) as T;
        throw new Error("unexpected synthetic request " + cmd);
      },
    });
  });
  afterEach(() => {
    releaseGitHub?.();
    releaseGitHub = undefined;
    cleanup();
    useUiStore.getState().setFindingsLimits(oldLimits);
    useUiStore.getState().selectFinding(null);
    client.clear();
    installTransport(original);
  });

  const view = (repo: string, active = true) => (
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <FindingsPanel repoPath={repo} active={active} />
      </TooltipProvider>
    </QueryClientProvider>
  );

  it("routes only the exact active provider and never paints a late same-name GitHub response into Bitbucket or GitLab", async () => {
    const { rerender } = render(view(github, false));
    expect(calls).toEqual([]);
    rerender(view(github));
    await waitFor(() => expect(calls).toHaveLength(4));
    expect(calls.map((c) => c.cmd).sort()).toEqual([
      "gh_code_scanning_alerts",
      "gh_dependabot_alerts",
      "gh_repo_advisories",
      "gh_secret_scanning_alerts",
    ]);
    const limits = useUiStore.getState().findingsLimits;
    expect(calls).toEqual(
      expect.arrayContaining([
        {
          cmd: "gh_dependabot_alerts",
          args: { repoPath: github, limit: limits.alerts },
        },
        {
          cmd: "gh_code_scanning_alerts",
          args: { repoPath: github, limit: limits.codeScanning },
        },
        {
          cmd: "gh_secret_scanning_alerts",
          args: { repoPath: github, limit: limits.secretScanning },
        },
        {
          cmd: "gh_repo_advisories",
          args: { repoPath: github, limit: limits.advisories },
        },
      ]),
    );
    await screen.findByText("Couldn't check code scanning alerts.");
    expect(
      screen.queryByText("No open code scanning alerts"),
    ).not.toBeInTheDocument();

    rerender(view(bitbucket));
    await screen.findByText("Synthetic partial Code Insights walk");
    expect(screen.getByText("1234567")).toBeVisible();
    expect(
      screen.getByText("No reports on topic — showing main."),
    ).toBeVisible();
    expect(
      screen.getByText("This report's annotations couldn't be read."),
    ).toBeVisible();
    expect(screen.getByText("Synthetic failed scanner")).toBeVisible();
    expect(screen.queryByText("No annotations.")).not.toBeInTheDocument();
    expect(calls.filter((c) => c.args?.repoPath === bitbucket)).toEqual([
      {
        cmd: "forge_bb_commit_findings",
        args: {
          repoPath: bitbucket,
          limit: useUiStore.getState().findingsLimits.bitbucket,
        },
      },
    ]);
    await act(async () => {
      releaseGitHub?.();
    });
    await waitFor(() =>
      expect(
        client.getQueryData(
          repoKeys.findingsPage(github, "alerts", limits.alerts),
        ),
      ).toEqual({
        availability: "forbidden",
        detail: null,
        truncated: false,
        alerts: [],
      }),
    );
    expect(screen.queryByText(/Your GitHub sign-in/)).not.toBeInTheDocument();
    expect(
      screen.queryByText("Couldn't check code scanning alerts."),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Synthetic partial Code Insights walk"),
    ).toBeVisible();

    rerender(view(gitlab));
    await screen.findByText("Synthetic GitLab artifact denied");
    expect(screen.getByText("Synthetic GitLab artifact expired")).toBeVisible();
    expect(
      screen.queryByText("Synthetic partial Code Insights walk"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("No SAST findings in this pipeline"),
    ).not.toBeInTheDocument();
    expect(calls.filter((c) => c.args?.repoPath === gitlab)).toEqual([
      {
        cmd: "forge_gl_pipeline_findings",
        args: {
          repoPath: gitlab,
          limit: useUiStore.getState().findingsLimits.gitlab,
        },
      },
    ]);
    expect(calls).toHaveLength(6);
    rerender(view(github));
    await screen.findByText(
      "Your GitHub sign-in can't read dependency alerts on this repository.",
    );
    expect(
      screen.queryByText("No open Dependabot alerts"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Synthetic GitLab artifact denied"),
    ).not.toBeInTheDocument();
    expect(calls).toHaveLength(6);
  });
  it("retains exact failed-scan annotation severity and identity through a failed page growth, then explicit retry", async () => {
    const first = oldLimits.bitbucket;
    let growth = 0;
    const annotation = {
      uuid: "annotation-high",
      externalId: null,
      annotationType: "VULNERABILITY",
      severity: "HIGH",
      summary: "Exact high vulnerability",
      details: null,
      path: "src/exact.ts",
      line: 7,
      link: null,
      result: null,
      createdOn: null,
    };
    const unknown = {
      ...annotation,
      uuid: "annotation-unknown",
      severity: null,
      summary: "Unknown severity annotation",
      path: "src/other.ts",
      line: 19,
    };
    bbPage = (limit) => {
      if (limit !== first && limit !== first + 100)
        throw Error("unexpected page limit");
      if (limit === first + 100 && ++growth === 1)
        throw Error("synthetic page unavailable");
      return {
        ...bb,
        reports: [
          {
            ...bb.reports[0],
            annotationsUnreadable: false,
            annotations: limit === first ? [annotation] : [annotation, unknown],
            annotationsTruncated: limit === first,
          },
        ],
      };
    };
    render(view(bitbucket));
    const high = await screen.findByRole("button", {
      name: /Exact high vulnerability/,
    });
    expect(within(high).getByText("High")).toBeVisible();
    expect(within(high).getByText("src")).toBeVisible();
    expect(within(high).getByText("/exact.ts:7")).toBeVisible();
    fireEvent.click(high);
    expect(useUiStore.getState().selectedFinding).toEqual({
      type: "bbFinding",
      reportUuid: "synthetic-report",
      annotationUuid: "annotation-high",
    });
    fireEvent.click(screen.getByRole("button", { name: /Load 100 more/ }));
    await screen.findByText(
      "Couldn't load more findings — showing the ones already loaded.",
    );
    expect(
      screen.getByRole("button", { name: /Exact high vulnerability/ }),
    ).toBeVisible();
    expect(
      screen.queryByText("Unknown severity annotation"),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Retry loading more findings" }),
    );
    const row = await screen.findByRole("button", {
      name: /Unknown severity annotation/,
    });
    expect(within(row).queryByText("High")).not.toBeInTheDocument();
    expect(within(row).queryByText("Low")).not.toBeInTheDocument();
    expect(within(row).getByText("src")).toBeVisible();
    expect(within(row).getByText("/other.ts:19")).toBeVisible();
    expect(
      screen.queryByText(
        "Couldn't load more findings — showing the ones already loaded.",
      ),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Load 100 more/ }),
    ).not.toBeInTheDocument();
    expect(calls).toEqual(
      [first, first + 100, first + 100].map((limit) => ({
        cmd: "forge_bb_commit_findings",
        args: { repoPath: bitbucket, limit },
      })),
    );
  });
  it("opens the exact immutable GitLab artifact finding and pipeline, never checkout branch or a second provider read", async () => {
    glReply = {
      ...gl,
      sast: {
        ...categories,
        detail: "Synthetic unreadable sibling report",
        findings: [
          {
            id: "finding-exact",
            name: "Synthetic exact vulnerability",
            severity: "Critical",
            description: "Synthetic evidence from exact immutable report",
            file: "src/a b#c.ts",
            startLine: 7,
            endLine: 8,
            scannerName: "Synthetic scanner",
            identifiers: [],
          },
        ],
      },
    };
    render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <FindingsPanel repoPath={gitlab} active />
          <FindingDetailView repoPath={gitlab} active />
        </TooltipProvider>
      </QueryClientProvider>,
    );
    await screen.findByText("Synthetic exact vulnerability");
    const rows = document.querySelectorAll<HTMLButtonElement>(
      'button[data-row="gl-sast-finding-exact"]',
    );
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row).toBeVisible();
    expect(within(row).getByText("/a b#c.ts:7")).toBeVisible();
    expect(within(row).getByText("Critical")).toBeVisible();
    expect(
      screen.getByText("Synthetic unreadable sibling report"),
    ).toBeVisible();
    fireEvent.click(row);
    expect(useUiStore.getState().selectedFinding).toEqual({
      type: "glFinding",
      category: "sast",
      id: "finding-exact",
    });
    await screen.findByText("Synthetic evidence from exact immutable report");
    expect(screen.getByText("src/a b#c.ts:7")).toBeVisible();
    expect(screen.getAllByText("Synthetic scanner")).toHaveLength(2);
    fireEvent.click(
      screen.getByRole("button", { name: "View file on GitLab" }),
    );
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(
      `https://gitlab.example.test/team/same/-/blob/${sha}/src/a%20b%23c.ts#L7`,
    );
    const pipeline = screen.getByTitle(
      "https://gitlab.example.test/team/same/-/pipelines/118",
    );
    fireEvent.click(pipeline);
    expect(openUrl).toHaveBeenLastCalledWith(
      "https://gitlab.example.test/team/same/-/pipelines/118",
    );
    expect(openUrl).toHaveBeenCalledTimes(2);
    expect(calls).toEqual([
      {
        cmd: "forge_gl_pipeline_findings",
        args: { repoPath: gitlab, limit: oldLimits.gitlab },
      },
    ]);
  });
});
