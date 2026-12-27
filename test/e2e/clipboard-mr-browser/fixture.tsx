import { QueryClientProvider } from "@tanstack/react-query";
import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MyWorkScreen } from "@/features/mywork/MyWorkScreen";
import { useClipboardMergeRequest } from "@/features/mywork/useClipboardMergeRequest";
import { WatchMrDialog } from "@/features/mywork/WatchMrDialog";
import { WorkDocumentBar } from "@/features/mywork/WorkDocumentBar";
import type { MyWorkItem } from "@/lib/git/types";
import type { WatchedMergeRequest } from "@/lib/git/types/gitlab-work";
import { useModalGateOpen } from "@/lib/hotkeys/modal-gate";
import { applyLanguage } from "@/lib/i18n/runtime";
import { queryClient } from "@/lib/query-client";
import type { AppSettings, RecentRepo } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { documentId } from "@/lib/stores/work-documents";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";

const params = new URLSearchParams(location.search);
const key = "clipboard-mr-fixture-settings-" + params.get("variant");
const host = "git.example.invalid";
const repoFullName = "team/sub/project";
const path = "/fixture/project";
const url = (n: number, h = host) =>
  `https://${h}/${repoFullName}/-/merge_requests/${n}`;
const recents: RecentRepo[] = [
  {
    path,
    name: "project",
    owner: "sub",
    repoName: "project",
    host,
    provider: "gitlab",
    lastOpenedAt: "",
  },
];
let settings: AppSettings = {
  ...structuredClone(DEFAULT_SETTINGS),
  ...JSON.parse(sessionStorage.getItem(key) ?? "{}"),
  uiLanguage: "en",
  autoCheckUpdates: false,
  analyticsEnabled: false,
  recordReplay: false,
  seenAnalyticsNotice: true,
  recentRepos: recents,
  theme: params.get("variant") === "dark" ? "dark" : "light",
  myWorkIncludeGitHub: false,
  myWorkWatchedMergeRequests: JSON.parse(sessionStorage.getItem(key) ?? "{}")
    .myWorkWatchedMergeRequests ?? [url(7)],
};
let diskSettings = structuredClone(settings);
queryClient.setQueryData(settingsKeys.settings, settings);
applyLanguage("en");
commitTheme(settings);
document.documentElement.dataset.appBrand = "giteverything";

function item(number: number, h = host): MyWorkItem {
  return {
    provider: "gitlab",
    host: h,
    repoFullName,
    repoOwner: "sub",
    repoName: "project",
    number,
    title: "Synthetic request " + number,
    isPullRequest: true,
    isDraft: false,
    updatedAt: new Date(Date.UTC(2026, 11, 1) - number * 60000).toISOString(),
    authorLogin: number === 1 ? "viewer" : "someone",
    labels: [],
    url: url(number, h),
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
let clipboard: string | null = null;
let accountId = "42";
const checks = new Map<number, number>();
let hold: number | null = null;
window.addEventListener("fixture-clipboard", (e) => {
  const detail = (e as CustomEvent<{ url: string | null; pulse: boolean }>)
    .detail;
  clipboard = detail.url;
  if (detail.pulse) void emit("tauri://blur").then(() => emit("tauri://focus"));
});
window.addEventListener("fixture-account", (e) => {
  accountId = (e as CustomEvent<string>).detail;
});
window.addEventListener("fixture-hold", (e) => {
  hold = (e as CustomEvent<number>).detail;
});
function gate(n: number) {
  document.documentElement.dataset.fixtureGate = String(n);
  return new Promise<void>((resolve) => {
    window.addEventListener(
      "fixture-release-" + n,
      () => {
        document.documentElement.dataset.fixtureGate = "";
        resolve();
      },
      { once: true },
    );
  });
}
function numberFromUrl(value: unknown) {
  if (typeof value !== "string") return null;
  const m = value.match(
    /^https:\/\/git\.example\.invalid\/team\/sub\/project\/-\/merge_requests\/(\d+)$/,
  );
  return m ? Number(m[1]) : null;
}
function resolveMr(number: number, check: boolean): WatchedMergeRequest {
  const count = check ? (checks.get(number) ?? 0) + 1 : 0;
  if (check) checks.set(number, count);
  // This is the synthetic service boundary only: the production renderer
  // consumes the actual eligibility wire shape (a verified account + unified
  // nonparticipant flag). Role array parsing is a separate Rust/backend test.
  const initialState =
    number === 6 ? "closed" : number === 11 ? "merged" : "opened";
  const eligibility = check
    ? {
        accountId:
          number === 5 ? "0" : number === 13 && count > 1 ? "43" : "42",
        login: number === 17 ? "different" : "viewer",
        nonparticipant:
          ![1, 2, 3].includes(number) && !(number === 12 && count > 1),
      }
    : undefined;
  return {
    item: item(number, check && number === 8 ? "git.shadow.invalid" : host),
    state: number === 14 && count > 1 ? "closed" : initialState,
    eligibility: check && number === 4 ? null : eligibility,
  };
}

installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    trace(command, args);
    switch (command) {
      case "gitlab_work_hosts":
        return [host] as T;
      case "gitlab_work_accounts": {
        const accounts = [{ host, login: "viewer", accountId }];
        trace(command, { accounts }, "done");
        return accounts as T;
      }
      case "gitlab_work_items": {
        const items =
          args?.section === "watched"
            ? ((args?.watchedUrls ?? []) as string[])
                .flatMap((u) => {
                  const n = numberFromUrl(u);
                  return n === null ? [] : [item(n)];
                })
                .filter((x) =>
                  args?.status === "merged" ? x.number === 11 : x.number !== 11,
                )
            : [item(20)];
        return { items, truncated: false } as T;
      }
      case "gitlab_work_mr_statuses":
        return [] as T;
      case "gitlab_work_todos":
        return { items: [], truncated: false } as T;
      case "gitlab_work_clipboard_url": {
        // The real OS clipboard API is deliberately not called. Only the
        // fixture's canonical supported-host result crosses the native seam.
        const value = numberFromUrl(clipboard) !== null ? clipboard : null;
        trace(command, { value }, "done");
        return value as T;
      }
      case "gitlab_work_watch_mr": {
        const n = numberFromUrl(args?.url);
        if (n === null) return rejected("invalid exact MR lookup");
        const check = args?.checkParticipation === true;
        const resolved = resolveMr(n, check);
        if (check && hold === n) {
          hold = null;
          await gate(n);
        }
        trace(
          command,
          { url: args?.url, checkParticipation: check, resolved },
          "done",
        );
        return resolved as T;
      }
      case "validate_repo":
        if (args?.path !== path)
          return rejected("validate outside fixture " + args?.path);
        return { root: path, name: "project" } as T;
      case "repo_origin_path":
        if (args?.repoPath !== path)
          return rejected("origin outside fixture " + args?.repoPath);
        return {
          host,
          authority: host,
          path: repoFullName,
          provider: "gitlab",
        } as T;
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
        if (args?.repoPath !== path)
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
        if (args?.repoPath !== path)
          return rejected("repo identity outside fixture");
        return (path + "/.git") as T;
      case "record_diagnostic_event":
        return undefined as T;
      case "app_store_lock_acquire":
        if (args?.store !== "settings.json")
          return rejected("unexpected lock " + args?.store);
        return "fixture-settings-lock" as T;
      case "app_store_lock_release":
        if (args?.id !== "fixture-settings-lock")
          return rejected("unexpected lock release");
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
  async (command, args) => {
    trace(command, args);
    const a = args as {
      key?: string;
      value?: unknown;
      path?: string;
      rid?: number;
    };
    switch (command) {
      case "plugin:store|load": {
        const ids: Record<string, number> = {
          "settings.json": 1,
          "local-prs.json": 2,
          "branch-rules.json": 3,
          "jira-links.json": 4,
        };
        return ids[a.path ?? ""] ?? rejected("unexpected store " + a.path);
      }
      case "plugin:store|get":
        return a.rid === 1 && a.key === "settings"
          ? [settings, true]
          : [null, false];
      case "plugin:store|set":
        if (a.rid !== 1 || a.key !== "settings")
          return rejected(command + ":" + a.key);
        settings = a.value as AppSettings;
        return undefined;
      case "plugin:store|entries":
        return a.rid === 1 ? [["settings", settings]] : [];
      case "plugin:store|reload":
        if (a.rid === 1) settings = structuredClone(diskSettings);
        return undefined;
      case "plugin:store|save":
        if (a.rid !== 1) return rejected("unexpected store save " + a.rid);
        diskSettings = structuredClone(settings);
        sessionStorage.setItem(key, JSON.stringify(diskSettings));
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
document.documentElement.dataset.fixtureCalls = "[]";
useUiStore.getState().openMyWork();

function ClipboardHarness() {
  const blocked = useModalGateOpen();
  const { proposal, dismiss } = useClipboardMergeRequest(
    true,
    blocked,
    recents,
  );
  return proposal ? (
    <WatchMrDialog
      open
      initial={proposal}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
    />
  ) : null;
}
function Fixture() {
  const active = useUiStore((s) =>
    s.workDocuments.documents.find(
      (d) => documentId(d) === s.workDocuments.activeId,
    ),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <ClipboardHarness />
          <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
            <WorkDocumentBar titleBar />
            <div className="gd-desktop-content flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
              {active && (
                <div
                  data-fixture-mr-landing={active.url}
                  data-fixture-mr-checkout={active.repoPath}
                >
                  Opened {active.title}
                </div>
              )}
              {/* Keep the production account/query Refresh controls mounted so the
                  account-A/B race can occur without mutating app/query state. */}
              <MyWorkScreen active />
            </div>
          </div>
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
