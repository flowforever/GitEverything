import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import { FindingsPanel } from "@/features/security-findings/FindingsPanel";
import type { BbFindingsOut } from "@/lib/bitbucket/security-findings";
import { repoKeys } from "@/lib/git/queries";
import type { ForgeStatus } from "@/lib/git/types";
import type { GlFindingsOut } from "@/lib/gitlab/security-findings";
import { useUiStore } from "@/lib/stores/ui";
import { installTransport } from "@/lib/transport";

const repos = {
  github: "/fixture/github/same",
  bitbucket: "/fixture/bitbucket/same",
  gitlab: "/fixture/gitlab/same",
} as const;
type Provider = keyof typeof repos;
const sha = "1234567890abcdef".repeat(2) + "12345678";
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, gcTime: Infinity } },
});
for (const provider of Object.keys(repos) as Provider[]) {
  const status = {
    provider,
    installed: true,
    authenticated: true,
    repo: "team/same",
    host: provider + ".example.test",
    login: "synthetic-user",
    capabilities: { securityFindings: true },
    implemented: {},
  } as ForgeStatus;
  client.setQueryData(["repo", repos[provider], "forge-status"], status);
}
const limits = useUiStore.getState().findingsLimits,
  root = document.documentElement;
const trace: Array<{ command: string; args?: Record<string, unknown> }> = [];
let releaseGithub: (() => void) | undefined;
let pageGrowth = 0;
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
const empty = {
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
    ...empty,
    availability: "forbidden",
    detail: "Synthetic GitLab artifact denied",
  },
  secretDetection: {
    ...empty,
    availability: "expired",
    detail: "Synthetic GitLab artifact expired",
  },
  codeQuality: empty,
};
client.getQueryCache().subscribe((event) => {
  const q = event.query;
  if (
    JSON.stringify(q.queryKey) ===
      JSON.stringify(
        repoKeys.findingsPage(repos.github, "alerts", limits.alerts),
      ) &&
    q.state.status === "success" &&
    (q.state.data as { availability?: string })?.availability === "forbidden"
  )
    root.dataset.githubLateSettled = "true";
});
function fail(msg: string): never {
  root.dataset.fixtureViolation = msg;
  throw Error(msg);
}
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    trace.push({ command, args });
    root.dataset.fixtureTrace = JSON.stringify(trace);
    const common = { detail: null, truncated: false };
    if (args?.repoPath === repos.github) {
      if (command === "gh_dependabot_alerts" && args.limit === limits.alerts) {
        await new Promise<void>((resolve) => {
          releaseGithub = resolve;
          root.dataset.githubHeld = "true";
        });
        return { ...common, availability: "forbidden", alerts: [] } as T;
      }
      if (
        command === "gh_code_scanning_alerts" &&
        args.limit === limits.codeScanning
      )
        return { ...common, availability: "indeterminate", alerts: [] } as T;
      if (
        command === "gh_secret_scanning_alerts" &&
        args.limit === limits.secretScanning
      )
        return { ...common, availability: "noResultsYet", alerts: [] } as T;
      if (command === "gh_repo_advisories" && args.limit === limits.advisories)
        return { ...common, availability: "notEnabled", advisories: [] } as T;
    }
    if (
      args?.repoPath === repos.gitlab &&
      command === "forge_gl_pipeline_findings" &&
      args.limit === limits.gitlab
    )
      return gl as T;
    if (
      args?.repoPath === repos.bitbucket &&
      command === "forge_bb_commit_findings"
    ) {
      const limit = args.limit;
      if (limit !== limits.bitbucket && limit !== limits.bitbucket + 100)
        fail("unexpected exact Code Insights limit");
      if (limit === limits.bitbucket + 100 && ++pageGrowth === 1)
        throw Error("Synthetic Code Insights page unavailable");
      const reply: BbFindingsOut = {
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
            annotations:
              limit === limits.bitbucket ? [annotation] : [annotation, unknown],
            annotationsTruncated: limit === limits.bitbucket,
            annotationsUnreadable: false,
          },
        ],
      };
      return reply as T;
    }
    return fail("unexpected synthetic provider request " + command);
  },
});
function App() {
  const [provider, setProvider] = useState<Provider>("github");
  const [active, setActive] = useState(false);
  return (
    <div className="flex h-screen flex-col">
      <div className="flex gap-3 border-b p-3">
        <button type="button" onClick={() => setActive(true)}>
          Activate fixture
        </button>
        {Object.keys(repos).map((p) => (
          <button
            type="button"
            key={p}
            onClick={() => {
              setProvider(p as Provider);
              setActive(true);
            }}
          >
            {p} fixture
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            if (!releaseGithub) fail("GitHub not held");
            releaseGithub();
            releaseGithub = undefined;
          }}
        >
          Release held GitHub
        </button>
      </div>
      <main data-provider={provider} className="flex min-h-0 flex-1 flex-col">
        <FindingsPanel repoPath={repos[provider]} active={active} />
      </main>
    </div>
  );
}
const mount = document.getElementById("root");
if (!mount) fail("no fixture root");
createRoot(mount).render(
  <QueryClientProvider client={client}>
    <TooltipProvider>
      <App />
    </TooltipProvider>
  </QueryClientProvider>,
);
