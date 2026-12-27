import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useMrChatStore } from "@/features/pulls/mr-chat/store";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import {
  branchRulesOptions,
  sharedBranchRulesOptions,
} from "@/lib/branch-rules/queries";
import { EMPTY_BRANCH_RULES } from "@/lib/branch-rules/types";
import type { PrDetails } from "@/lib/git/types";
import type { JiraConnection } from "@/lib/jira/store";
import type { JiraIssueDetails } from "@/lib/jira/types";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";
import { conversationReads } from "./conversation-fixture-data";

const root = document.documentElement;
const query = new URLSearchParams(location.search);
const scenario = query.get("scenario") ?? "normal";
if (!["normal", "account-mismatch", "ambiguous"].includes(scenario))
  throw Error("Unknown Jira fixture scenario");
const repoPath = "/fixture/jira-review";
const repoKey = repoPath + "/.git";
const identity = {
  host: "git.example.test",
  repoFullName: "fixture/project",
  number: 42,
};
const mrUrl = "https://git.example.test/fixture/project/-/merge_requests/42";
const title = "SHARED-12 CLOUD-7 LOCKED-9 UNKNOWN-1 — Jira review";
const filePath = "src/fixture.ts";
const reads = conversationReads({
  ...identity,
  source: "feat/fixture-jira",
  url: mrUrl,
  headSha: "a".repeat(40),
  files: [{ path: filePath, additions: 1, deletions: 1 }],
  diff: "",
  reviewCenter: true,
});
const details = reads.get("forge_pr_view") as PrDetails;
details.title = title;
details.body =
  "Review SHARED-12 and CLOUD-7. Unmapped UNKNOWN-1.\n\nCode: `SHARED-99` and [existing hyperlink](https://example.invalid/SHARED-98).\n\nPrivate fixture MR text NEVER_SEND_TO_JIRA_123.";
details.commits[0].headline = "fix: CLOUD-7 and SHARED-12";
details.comments[0].body =
  "Follow-up on CLOUD-7; token-like NEVER_SEND_TO_JIRA_456.";
const dc = "https://jira.example.test/engineering";
const cloud = "fixture-review.atlassian.net";
const connections: JiraConnection[] = [
  {
    site: dc,
    kind: "data-center",
    name: "Fixture DC",
    accountId: "fixture-dc-account",
    revision: "dc-v1",
  },
  {
    site: cloud,
    kind: "cloud",
    name: "Fixture Cloud",
    accountId: "fixture-cloud-account",
    revision: "cloud-v1",
  },
];
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  autoCheckUpdates: false,
  seenGuideNudge: true,
  theme: query.get("theme") === "dark" ? ("dark" as const) : ("light" as const),
  recentRepos: [
    {
      name: "project",
      repoName: "project",
      path: repoPath,
      owner: "fixture",
      host: identity.host,
      provider: "gitlab",
      lastOpenedAt: "2026-10-01T08:00:00Z",
    },
  ],
};
const trace: Record<string, unknown>[] = [];
function entry(command: string, args?: Record<string, unknown>) {
  trace.push({ command, ...args });
  root.dataset.fixtureTrace = JSON.stringify(trace);
}
function reject(message: string): never {
  root.dataset.fixtureViolation = [root.dataset.fixtureViolation, message]
    .filter(Boolean)
    .join("; ");
  throw Error(message);
}
function expect(condition: unknown, message: string): asserts condition {
  if (!condition) reject(message);
}
const stores = new Map<
  number,
  { name: string; data: Record<string, unknown> }
>();
const disk = new Map<string, Record<string, unknown>>([
  ["settings.json", { settings }],
  [
    "jira-links.json",
    {
      __jira_connections_v1__: {
        connections,
        defaultSite: scenario === "ambiguous" ? null : dc,
      },
    },
  ],
]);
const initial = (name: string) => structuredClone(disk.get(name) ?? {});
mockWindows("main");
mockIPC(
  (command, raw) => {
    const args = (raw ?? {}) as Record<string, unknown>;
    if (command === "plugin:opener|open_url") {
      entry(command, args);
      expect(
        [
          dc + "/browse/SHARED-12",
          dc + "/browse/SHARED-10",
          "https://" + cloud + "/browse/CLOUD-7",
          dc + "/secure/FixtureDoc.jspa",
          dc + "/browse/LOCKED-9",
        ].includes(String(args.url)),
        "Unexpected external URL",
      );
      return;
    }
    if (command === "plugin:store|load") {
      const name = String(args.path);
      expect(
        /^(settings|pr-reviews|notifications|notification-overrides|analytics|pr-review-drafts|jira-links|repo-lens|mr-chat|agent-sessions)\.json$/.test(
          name,
        ),
        "Unexpected store: " + name,
      );
      const existing = [...stores].find(([, store]) => store.name === name);
      if (existing) return existing[0];
      const rid = stores.size + 1;
      stores.set(rid, { name, data: initial(name) });
      return rid;
    }
    if (command.startsWith("plugin:store|")) {
      const store = stores.get(Number(args.rid));
      if (!store) return reject("Unknown store handle");
      const key = String(args.key);
      switch (command) {
        case "plugin:store|get":
          return [store.data[key] ?? null, Object.hasOwn(store.data, key)];
        case "plugin:store|has":
          return Object.hasOwn(store.data, key);
        case "plugin:store|entries":
          return Object.entries(store.data);
        case "plugin:store|set":
          store.data[key] = structuredClone(args.value);
          return;
        case "plugin:store|delete":
          return delete store.data[key];
        case "plugin:store|reload":
          store.data = initial(store.name);
          return;
        case "plugin:store|save":
          disk.set(store.name, structuredClone(store.data));
          return;
      }
    }
    return reject("Unexpected native command: " + command);
  },
  { shouldMockEvents: true },
);
const project = (key: string) => ({
  id: key,
  key,
  name: "Fixture " + key,
  avatarUrl: "",
});
const now = new Date().toISOString();
function issue(site: string, key: string): JiraIssueDetails {
  const isDC = site === dc;
  return {
    key,
    summary:
      key === "SHARED-10"
        ? "Fixture exact parent"
        : isDC
          ? "DC fixture exact issue"
          : "Cloud fixture exact issue",
    statusName: isDC ? "In Review" : "Done",
    statusCategory: isDC ? "indeterminate" : "done",
    priorityName: isDC ? "High" : "Low",
    assignee: {
      id: isDC ? "dc-user" : "cloud-user",
      label: isDC ? "DC Assignee" : "Cloud Assignee",
      avatarUrl: "",
      isBot: false,
    },
    issueTypeName: "Task",
    issueTypeIconUrl: "",
    labels: [],
    createdAt: now,
    updatedAt: now,
    url: (isDC ? site : "https://" + site) + "/browse/" + key,
    storyPoints: null,
    sprintName: null,
    sprintState: null,
    parent:
      key === "SHARED-12"
        ? { key: "SHARED-10", summary: "Fixture exact parent" }
        : null,
    components: [],
    fixVersions: [],
    reporter: null,
    dueDate: null,
    resolutionName: null,
    descriptionMd: "Cloud description for " + key,
    comments: [],
    viewerAccountId: isDC ? "fixture-dc-account" : "fixture-cloud-account",
    timeTracking: null,
    worklogs: [],
    worklogsTotal: 0,
    ...(isDC
      ? {
          descriptionHtml: `<p><strong>DC sanitized description ${key}</strong></p><p><a href="/engineering/secure/FixtureDoc.jspa">Fixture safe relative link</a> <a href="javascript:alert(1)">Unsafe JS link</a> <a href="https://user:pass@bad.invalid/private">Unsafe credential link</a></p><img src="https://blocked.invalid/private.png" onerror="window.__fixtureInjection=true"><iframe src="https://blocked.invalid/frame"></iframe><script>window.__fixtureInjection=true</script><form action="https://blocked.invalid/leak"><input name="secret" value="fixture-private"></form>`,
        }
      : {}),
  };
}
let held:
  | { resolve: (value: JiraIssueDetails) => void; issue: JiraIssueDetails }
  | undefined;
let holdNext = false;
window.addEventListener("fixture-jira-control", (event) => {
  switch ((event as CustomEvent<string>).detail) {
    case "hold-dc":
      holdNext = true;
      break;
    case "release-dc":
      if (!held) return reject("No held Jira issue");
      entry("fixture_release_dc");
      held.resolve(held.issue);
      held = undefined;
      break;
    default:
      reject("Unknown synthetic Jira control");
  }
});
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (command.includes("diagnostic")) return undefined as T;
    if (command.startsWith("jira_")) {
      entry(command, args);
      expect(args?.site === dc || args?.site === cloud, "Unexpected Jira site");
      if (command === "jira_project_catalog") {
        expect(
          Object.keys(args ?? {})
            .sort()
            .join(",") === "site",
          "Unexpected catalog payload",
        );
        const isDC = args?.site === dc;
        return {
          accountId: isDC
            ? "fixture-dc-account"
            : scenario === "account-mismatch"
              ? "wrong-fixture-account"
              : "fixture-cloud-account",
          projects: (isDC ? ["SHARED", "LOCKED"] : ["SHARED", "CLOUD"]).map(
            project,
          ),
        } as T;
      }
      if (command === "jira_issue_view") {
        expect(
          Object.keys(args ?? {})
            .sort()
            .join(",") === "key,site",
          "MR data or credentials leaked to Jira read",
        );
        const key = String(args?.key);
        expect(
          args?.site === dc
            ? ["SHARED-12", "SHARED-10", "LOCKED-9"].includes(key)
            : key === "CLOUD-7",
          "Wrong Jira host/key",
        );
        if (key === "LOCKED-9")
          throw Error("Jira 403: synthetic access denied");
        const value = issue(String(args?.site), key);
        if (key === "SHARED-12" && holdNext) {
          holdNext = false;
          return new Promise<JiraIssueDetails>((resolve) => {
            held = { resolve, issue: value };
            entry("fixture_held_dc");
          }) as Promise<T>;
        }
        return value as T;
      }
      return reject("Unpermitted Jira operation: " + command);
    }
    if (reads.has(command)) {
      expect(
        args?.repoPath == null || args.repoPath === repoPath,
        "Forge repo retarget",
      );
      expect(args?.number == null || args.number === 42, "Forge MR retarget");
      return reads.get(command) as T;
    }
    switch (command) {
      case "repo_origin_path":
        return {
          path: identity.repoFullName,
          host: identity.host,
          authority: identity.host,
          provider: "gitlab",
        } as T;
      case "git_repo_identity":
        expect(args?.repoPath === repoPath, "Wrong synthetic repo identity");
        return repoKey as T;
      case "app_store_lock_acquire":
        return null as T;
      case "get_secret":
        return null as T;
      case "agent_detect":
        return {
          found: false,
          authed: "unknown",
          path: null,
          version: null,
        } as T;
      case "read_agent_commands":
        return [] as T;
      case "agent_progress_settings":
        return { scopeRoots: [], autoTrackRegistered: false } as T;
      case "read_repo_ai_ignore":
        return [] as T;
      case "read_repo_instructions":
        return null as T;
      case "forge_pr_external_reviews":
        return { items: [], reviewers: [], incomplete: false } as T;
      default:
        if (
          /post|comment|approve|merge|push|commit|edit|write|session/.test(
            command,
          )
        )
          return reject("Unpermitted write: " + command);
        throw Error("Unhandled optional fixture command: " + command);
    }
  },
});
queryClient.setDefaultOptions({ queries: { retry: false } });
queryClient.setQueryData(
  branchRulesOptions(repoPath).queryKey,
  EMPTY_BRANCH_RULES,
);
queryClient.setQueryData(
  sharedBranchRulesOptions(repoPath).queryKey,
  EMPTY_BRANCH_RULES,
);
useDiffLayoutStore.setState({ mrChatCollapsed: true });
useMrChatStore.setState({ hydrated: true });
commitTheme(settings);
async function openMR() {
  await new Promise<void>((onApplied) =>
    useUiStore
      .getState()
      .openRepo({ root: repoPath, name: "project" }, { onApplied }),
  );
  await new Promise<void>((onApplied) =>
    useUiStore.getState().openPr({
      kind: "remote",
      ref: "42",
      repoPath,
      repoName: "project",
      section: "conversation",
      document: {
        ...identity,
        title,
        section: "conversation",
        repoPath,
        repoName: "project",
        url: mrUrl,
      },
      onApplied,
    }),
  );
  const mount = document.getElementById("root");
  if (!mount || useUiStore.getState().selectedPr?.id !== "42")
    return reject("MR fixture did not open");
  createRoot(mount).render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
            <RemotePrView repoPath={repoPath} number={42} retainedDocument />
          </div>
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>,
  );
  root.dataset.fixtureReady = "true";
}
void openMR();
