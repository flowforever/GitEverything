import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { FindingDetailView } from "@/features/security-findings/FindingDetailView";
import { FindingsPanel } from "@/features/security-findings/FindingsPanel";
import type { BbFindingsOut } from "@/lib/bitbucket/security-findings";
import {
  hostSecurityFindings,
  SECURITY_FINDINGS_CONTRIBUTION,
  SECURITY_FINDINGS_ID,
  useSecurityFindingsContribution,
} from "@/lib/extensions/security-findings-adapter";
import { repoKeys } from "@/lib/git/queries";
import type { ForgeProvider, ForgeStatus } from "@/lib/git/types";
import type { GlFindingsOut } from "@/lib/gitlab/security-findings";
import { useUiStore } from "@/lib/stores/ui";
import { installTransport } from "@/lib/transport";

const REPO = "/fixture/checkout";
const OTHER = "/fixture/other";
const native = vi.fn();
const limits = {
  alerts: 100,
  codeScanning: 200,
  secretScanning: 300,
  advisories: 400,
  gitlab: 200,
  bitbucket: 300,
};
const status = (provider: ForgeProvider): ForgeStatus => ({
  provider,
  installed: true,
  authenticated: true,
  repo: "team/project",
  host: provider + ".e2e.test",
  login: "fixture-user",
  capabilities: {
    pullRequests: true,
    draftPrs: true,
    issues: true,
    labels: true,
    milestones: true,
    reactions: true,
    discussions: false,
    stars: true,
    ci: true,
    webhooks: true,
    approvals: true,
    securityFindings: true,
  },
  implemented: {} as ForgeStatus["implemented"],
});
const empty = {
  availability: "available",
  detail: null,
  alerts: [],
  truncated: false,
};
const SECRET = {
  number: 7,
  state: "open",
  secretType: "fixture-type",
  secretTypeDisplayName: "Synthetic credential type",
  validity: "unknown",
  publiclyLeaked: null,
  htmlUrl: "https://github.e2e.test/team/project/security/secret-scanning/7",
  createdAt: "",
  updatedAt: "",
};
const ghSecret = { ...empty, alerts: [SECRET] };
const gl: GlFindingsOut = {
  pipelineState: "found",
  pipeline: {
    id: 9,
    iid: 9,
    status: "success",
    sha: "a".repeat(40),
    ref: "main",
    webUrl: "https://gitlab.e2e.test/team/project/-/pipelines/9",
    createdAt: "",
    finishedAt: null,
  },
  requestedRef: "main",
  usedFallback: false,
  fallbackRef: null,
  defaultRef: "main",
  projectWebUrl: "https://gitlab.e2e.test/team/project",
  sast: {
    availability: "forbidden",
    detail: "Fixture access denied",
    findings: [],
    truncated: false,
  },
  secretDetection: {
    availability: "available",
    detail: null,
    findings: [],
    truncated: false,
  },
  codeQuality: {
    availability: "available",
    detail: null,
    findings: [
      {
        fingerprint: "fixture",
        checkName: "Fixture linter",
        severity: "major",
        description: "Synthetic quality finding",
        path: "source.ts",
        line: 3,
      },
    ],
    truncated: false,
  },
};
const bb: BbFindingsOut = {
  availability: "forbidden",
  detail: "Fixture report denied",
  requestedRef: "main",
  usedFallback: false,
  fallbackRef: null,
  defaultRef: "main",
  commitSha: null,
  commitWebUrl: null,
  reports: [],
  truncated: false,
};
const fixtures: Record<string, unknown> = {
  gh_dependabot_alerts: empty,
  gh_code_scanning_alerts: empty,
  gh_secret_scanning_alerts: ghSecret,
  gh_repo_advisories: {
    availability: "available",
    detail: null,
    advisories: [],
    truncated: false,
  },
  forge_gl_pipeline_findings: gl,
  forge_bb_commit_findings: bb,
};
function providerClient(provider: ForgeProvider, repo = REPO) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(["repo", repo, "forge-status"], status(provider));
  return client;
}
function wrappers(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <TooltipProvider>{children}</TooltipProvider>
      </QueryClientProvider>
    );
  };
}
function expectCalls(
  expected: Array<[string, { repoPath: string; limit: number }]>,
) {
  expect(native.mock.calls).toHaveLength(expected.length);
  expect(native.mock.calls).toEqual(expect.arrayContaining(expected));
}
beforeEach(() => {
  native.mockClear();
  useUiStore.setState(useUiStore.getInitialState(), true);
  useUiStore.setState({ repoPath: REPO, findingsLimits: limits });
  installTransport({
    invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
      native(command, args);
      if (!Object.hasOwn(fixtures, command))
        throw new Error("Unexpected native action");
      return fixtures[command] as T;
    },
  });
});

describe("built-in security findings contribution", () => {
  it("registers only the immutable host contribution, recognizes exact provider and capability", () => {
    expect(hostSecurityFindings.resolve(SECURITY_FINDINGS_ID)).toBe(
      SECURITY_FINDINGS_CONTRIBUTION,
    );
    expect(Object.isFrozen(SECURITY_FINDINGS_CONTRIBUTION.contributes)).toBe(
      true,
    );
    expect(() => hostSecurityFindings.resolve("external.security")).toThrow();
    expect(
      hostSecurityFindings
        .scope(status("github"))
        .ownsSelection({ type: "secretScanning", number: 7 }),
    ).toBe(true);
    expect(
      hostSecurityFindings
        .scope(status("gitlab"))
        .ownsSelection({ type: "secretScanning", number: 7 }),
    ).toBe(false);
    expect(
      hostSecurityFindings
        .scope(null)
        .ownsSelection({ type: "secretScanning", number: 7 }),
    ).toBe(false);
    expect(
      hostSecurityFindings.scope({ ...status("github"), authenticated: false })
        .github,
    ).toBe(false);
    expect(
      hostSecurityFindings.scope({
        ...status("github"),
        capabilities: {
          ...status("github").capabilities,
          securityFindings: false,
        },
      }).github,
    ).toBe(false);
    expect(native).not.toHaveBeenCalled();
  });

  it.each([
    [
      "github",
      [
        ["gh_dependabot_alerts", 100],
        ["gh_code_scanning_alerts", 200],
        ["gh_secret_scanning_alerts", 300],
        ["gh_repo_advisories", 400],
      ],
    ],
    ["gitlab", [["forge_gl_pipeline_findings", 200]]],
    ["bitbucket", [["forge_bb_commit_findings", 300]]],
  ] as const)(
    "preserves %s actual scoped query and page limits without another provider's read",
    async (provider, routes) => {
      const client = providerClient(provider, OTHER);
      const { rerender } = renderHook(
        ({ active }) =>
          useSecurityFindingsContribution({
            repoPath: OTHER,
            status: status(provider),
            active,
            limits,
          }),
        { initialProps: { active: false }, wrapper: wrappers(client) },
      );
      expect(native).not.toHaveBeenCalled();
      rerender({ active: true });
      await waitFor(() => expect(native).toHaveBeenCalledTimes(routes.length));
      expectCalls(
        routes.map(([command, limit]) => [command, { repoPath: OTHER, limit }]),
      );
      await waitFor(() => expect(client.isFetching()).toBe(0));
      expectCalls(
        routes.map(([command, limit]) => [command, { repoPath: OTHER, limit }]),
      );
    },
  );

  it("does not read findings when the recognized host lacks authorization or capability", () => {
    const client = providerClient("github");
    const { rerender } = renderHook(
      ({ value }) =>
        useSecurityFindingsContribution({
          repoPath: REPO,
          status: value,
          active: true,
          limits,
        }),
      {
        initialProps: { value: { ...status("github"), authenticated: false } },
        wrapper: wrappers(client),
      },
    );
    expect(native).not.toHaveBeenCalled();
    rerender({
      value: {
        ...status("github"),
        capabilities: {
          ...status("github").capabilities,
          securityFindings: false,
        },
      },
    });
    expect(native).not.toHaveBeenCalled();
  });

  it("actual list and detail share existing GitHub cache and exact selection; provider switch retires foreign detail", async () => {
    const client = providerClient("github");
    const Wrapper = wrappers(client);
    const { container } = render(
      <Wrapper>
        <FindingsPanel repoPath={REPO} active />
        <FindingDetailView repoPath={REPO} active />
      </Wrapper>,
    );
    await waitFor(() =>
      expect(container.querySelector('[data-row="secret-7"]')).not.toBeNull(),
    );
    const row = container.querySelector('[data-row="secret-7"]');
    expect(row).not.toBeNull();
    if (!row) throw new Error("Expected exact row");
    fireEvent.click(row);
    expect(
      await screen.findByRole("heading", { name: "Synthetic credential type" }),
    ).toBeInTheDocument();
    expect(useUiStore.getState().selectedFinding).toEqual({
      type: "secretScanning",
      number: 7,
    });
    expectCalls([
      ["gh_dependabot_alerts", { repoPath: REPO, limit: 100 }],
      ["gh_code_scanning_alerts", { repoPath: REPO, limit: 200 }],
      ["gh_secret_scanning_alerts", { repoPath: REPO, limit: 300 }],
      ["gh_repo_advisories", { repoPath: REPO, limit: 400 }],
    ]);
    expect(
      client.getQueryData(repoKeys.findingsPage(REPO, "secretScanning", 300)),
    ).toEqual(ghSecret);
    await act(async () => {
      client.setQueryData(["repo", REPO, "forge-status"], status("gitlab"));
    });
    await waitFor(() => expect(native).toHaveBeenCalledTimes(5));
    expect(
      screen.queryByRole("heading", { name: "Synthetic credential type" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("This finding is no longer in the list."),
    ).toBeInTheDocument();
    expect(
      client.getQueryData(repoKeys.findingsPage(REPO, "secretScanning", 300)),
    ).toEqual(ghSecret);
    expect(native).toHaveBeenLastCalledWith("forge_gl_pipeline_findings", {
      repoPath: REPO,
      limit: 200,
    });
  });

  it("actual Bitbucket list shows forbidden report metadata and never a reassuring empty result", async () => {
    const client = providerClient("bitbucket");
    const Wrapper = wrappers(client);
    render(
      <Wrapper>
        <FindingsPanel repoPath={REPO} active />
      </Wrapper>,
    );
    await waitFor(() => expect(native).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByText("Fixture report denied"),
    ).toBeInTheDocument();
    expectCalls([["forge_bb_commit_findings", { repoPath: REPO, limit: 300 }]]);
  });
});
