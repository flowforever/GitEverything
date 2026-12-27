import { QueryClientProvider } from "@tanstack/react-query";
import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ActivityDock } from "@/features/activity/ActivityDock";
import { MyWorkScreen } from "@/features/mywork/MyWorkScreen";
import { useBrowserMrHandoff } from "@/features/mywork/useBrowserMrHandoff";
import { WorkDocumentBar } from "@/features/mywork/WorkDocumentBar";
import { WorkspaceMrLinks } from "@/features/pulls/WorkspaceMrLinks";
import type { MyWorkItem } from "@/lib/git/types";
import type { WatchedMergeRequest } from "@/lib/git/types/gitlab-work";
import { applyLanguage } from "@/lib/i18n/runtime";
import { queryClient } from "@/lib/query-client";
import type { AppSettings, RecentRepo } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { pushNotification } from "@/lib/stores/notifications";
import { useUiStore } from "@/lib/stores/ui";
import { documentId } from "@/lib/stores/work-documents";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";

const params = new URLSearchParams(location.search);
const host = "git.example.invalid";
const otherHost = "git.other.invalid";
const destinations = [
  { host, slug: "team-a/sub/project", path: "/fixture/a", title: "Alpha" },
  { host, slug: "team-b/sub/project", path: "/fixture/b", title: "Beta" },
  {
    host: otherHost,
    slug: "team-a/sub/project",
    path: "/fixture/c",
    title: "Gamma",
  },
  {
    host,
    slug: "team-a/sub/project",
    path: "/fixture/repointed",
    title: "Decoy",
  },
];
const recents: RecentRepo[] = destinations
  .map((d) => ({
    path: d.path,
    owner: "sub",
    name: "project",
    repoName: "project",
    host: d.host,
    provider: "gitlab",
    lastOpenedAt: "",
  }))
  .reverse();
const settings: AppSettings = {
  ...structuredClone(DEFAULT_SETTINGS),
  uiLanguage: "en",
  autoCheckUpdates: false,
  analyticsEnabled: false,
  recordReplay: false,
  seenAnalyticsNotice: true,
  recentRepos: recents,
  theme: params.get("variant") === "dark" ? "dark" : "light",
  myWorkIncludeGitHub: false,
};
queryClient.setQueryData(settingsKeys.settings, settings);
applyLanguage("en");
commitTheme(settings);
document.documentElement.dataset.appBrand = "giteverything";
const url = (d: (typeof destinations)[number], n = 42) =>
  `https://${d.host}/${d.slug}/-/merge_requests/${n}`;
function item(d: (typeof destinations)[number], n = 42): MyWorkItem {
  return {
    provider: "gitlab",
    host: d.host,
    repoFullName: d.slug,
    repoOwner: "sub",
    repoName: "project",
    number: n,
    title: d.title + " review " + n,
    isPullRequest: true,
    isDraft: false,
    updatedAt: "2026-12-01T10:00:00Z",
    authorLogin: "viewer",
    labels: [],
    url: url(d, n),
    targetBranch: "main",
  };
}
const calls: { command: string; args: unknown; phase: string }[] = [];
function trace(command: string, args: unknown, phase = "start") {
  calls.push({ command, args, phase });
  document.documentElement.dataset.fixtureCalls = JSON.stringify(calls);
}
function rejected(command: string): never {
  document.documentElement.dataset.fixtureViolation = command;
  throw Error("Unexpected synthetic command " + command);
}
let requests: { url: string; foreground: boolean }[] = [];
window.addEventListener("fixture-browser", (e) => {
  requests.push(
    (e as CustomEvent<{ url: string; foreground: boolean }>).detail,
  );
  void emit("browser-integration-ready");
});
let holdWorkRefresh = false;
let refreshWorkTitle = false;
let releaseWorkRefresh: (() => void) | undefined;
window.addEventListener("fixture-hold-work-refresh", () => {
  holdWorkRefresh = true;
});
window.addEventListener("fixture-release-work-refresh", () => {
  refreshWorkTitle = true;
  releaseWorkRefresh?.();
});
let passedGate = false;
window.addEventListener("fixture-release", () => {
  passedGate = true;
});
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    trace(command, args);
    switch (command) {
      case "browser_integration_take": {
        const batch = requests;
        requests = [];
        return batch as T;
      }
      case "gitlab_work_hosts":
        return [host, otherHost] as T;
      case "gitlab_work_accounts":
        return [
          { host, login: "viewer", accountId: "42" },
          { host: otherHost, login: "viewer", accountId: "57" },
        ] as T;
      case "gitlab_work_items": {
        if (
          holdWorkRefresh &&
          args?.section === "mine" &&
          args?.status === "open"
        ) {
          holdWorkRefresh = false;
          document.documentElement.dataset.fixtureWorkRefresh = "held";
          await new Promise<void>((resolve) => {
            releaseWorkRefresh = resolve;
          });
          document.documentElement.dataset.fixtureWorkRefresh = "released";
        }
        return {
          items: destinations.slice(0, 3).map((d) => {
            const row = item(d);
            return refreshWorkTitle && d.title === "Alpha"
              ? { ...row, title: row.title + " refreshed" }
              : row;
          }),
          truncated: false,
        } as T;
      }
      case "gitlab_work_mr_statuses":
        return [] as T;
      case "gitlab_work_todos":
        return { items: [], truncated: false } as T;
      case "gitlab_work_watch_mr": {
        const d = destinations
          .slice(0, 3)
          .find((d) => [42, 43, 44].some((n) => url(d, n) === args?.url));
        if (!d) return rejected("invalid MR lookup " + args?.url);
        const n = Number(String(args?.url).split("/").at(-1));
        if (n === 44) {
          document.documentElement.dataset.fixtureGate = "44";
          while (!passedGate)
            await new Promise((resolve) => setTimeout(resolve, 25));
        }
        const result: WatchedMergeRequest = {
          item: item(d, n),
          state: "opened",
        };
        trace(command, args, "done");
        return result as T;
      }
      case "validate_repo": {
        const d = destinations.find((d) => d.path === args?.path);
        if (!d) return rejected("invalid path " + args?.path);
        return { root: d.path, name: "project" } as T;
      }
      case "repo_origin_path": {
        const d = destinations.find((d) => d.path === args?.repoPath);
        if (!d) return rejected("origin outside fixture " + args?.repoPath);
        return {
          host: d.host.split(":")[0],
          authority: d.host,
          path: d.title === "Decoy" ? "wrong/team/project" : d.slug,
          provider: "gitlab",
        } as T;
      }
      case "git_status":
      case "git_default_branch":
      case "git_remotes":
      case "git_op_state":
      case "git_oplog_check":
      case "read_repo_branch_rules":
      case "git_worktree_list_user":
      case "git_remote_branches":
      case "git_branches":
      case "git_stash_count": {
        if (!destinations.some((d) => d.path === args?.repoPath))
          return rejected(command + ": outside fixture");
        const reads: Record<string, unknown> = {
          git_status: {
            branch: { name: "main", oid: "a".repeat(40), detached: false },
            entries: [],
          },
          git_default_branch: "main",
          git_remotes: ["origin"],
          git_op_state: {
            merging: false,
            rebasing: false,
            cherryPicking: false,
            reverting: false,
            editPaused: false,
            rebaseStop: null,
          },
          git_oplog_check: [],
          read_repo_branch_rules: null,
          git_worktree_list_user: [],
          git_remote_branches: [],
          git_branches: [],
          git_stash_count: 0,
        };
        return reads[command] as T;
      }
      case "git_repo_identity":
        if (!destinations.some((d) => d.path === args?.repoPath))
          return rejected("repo identity outside fixture");
        return (args?.repoPath + "/.git") as T;
      case "record_diagnostic_event":
        return undefined as T;
      default:
        return rejected(command);
    }
  },
});
Object.defineProperty(globalThis, "isTauri", {
  value: true,
  configurable: true,
});
mockWindows("main");
mockIPC(
  (command, args) => {
    trace(command, args);
    const a = args as { key?: string; path?: string; rid?: number };
    switch (command) {
      case "browser_integration_take": {
        const batch = requests;
        requests = [];
        return batch;
      }
      case "plugin:store|load": {
        const ids: Record<string, number> = {
          "settings.json": 1,
          "local-prs.json": 2,
          "branch-rules.json": 3,
          "jira-links.json": 4,
          "notifications.json": 5,
          "notification-overrides.json": 6,
          "pr-reviews.json": 7,
          "repo-lens.json": 8,
        };
        return ids[a.path ?? ""] ?? rejected("unexpected store " + a.path);
      }
      case "plugin:store|get":
        return a.rid === 1 && a.key === "settings"
          ? [settings, true]
          : [null, false];
      case "plugin:store|entries":
        return a.rid === 1 ? [["settings", settings]] : [];
      case "plugin:store|set":
        if (a.rid !== 5) return rejected("unexpected store write");
        return undefined;
      case "plugin:store|reload":
        return undefined;
      case "plugin:window|is_focused":
        return false;
      case "plugin:app|identifier":
        return "io.github.flowforever.gitdesktop";
      case "plugin:app|version":
        return "0.15.111";
      case "record_diagnostic_event":
        return undefined;
      default:
        return rejected(command);
    }
  },
  { shouldMockEvents: true },
);
useUiStore.getState().openMyWork();
for (const d of destinations.slice(0, 3))
  pushNotification({
    kind: "pr-opened",
    tone: "info",
    title: "Notification " + d.title,
    subtitle: d.title + " review 42",
    repoPath: d.path,
    repoName: "project",
    target: { type: "pr", kind: "remote", ref: "42" },
  });
pushNotification({
  kind: "checks-passed",
  tone: "success",
  title: "Notification Repo Alpha",
  repoPath: destinations[0].path,
  repoName: "project",
  target: { type: "repo", tab: "history" },
});
function Fixture() {
  useBrowserMrHandoff(true, false, recents);
  const view = useUiStore((s) => s.view);
  const repoPath = useUiStore((s) => s.repoPath);
  const repoTab = useUiStore((s) => s.repoTab);
  const docs = useUiStore((s) => s.workDocuments);
  const active = docs.documents.find((d) => documentId(d) === docs.activeId);
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <WorkspaceMrLinks />
          <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
            <WorkDocumentBar titleBar />
            <div className="flex justify-end">
              <ActivityDock />
            </div>
            <div className="gd-desktop-content flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
              {view === "mywork" ? (
                <MyWorkScreen active />
              ) : (
                <div
                  data-fixture-mr-landing={active?.url}
                  data-fixture-mr-checkout={active?.repoPath}
                  data-fixture-repo-landing={
                    view === "repo" ? repoPath : undefined
                  }
                  data-fixture-repo-tab={view === "repo" ? repoTab : undefined}
                >
                  <h2>{active?.title}</h2>
                  <a data-fixture-link="beta" href={url(destinations[1])}>
                    Related Beta
                  </a>
                  <br />
                  <a
                    data-fixture-link="gamma"
                    href={
                      url(destinations[2], 43) + "?private=synthetic#note_123"
                    }
                  >
                    Related Gamma
                  </a>
                  <br />
                  <a data-fixture-link="slow" href={url(destinations[0], 44)}>
                    Related slow Alpha
                  </a>
                </div>
              )}
            </div>
          </div>
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
