import { QueryClientProvider } from "@tanstack/react-query";
import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import {
  repo,
  settings as repoSettings,
} from "../../apple-repo-browser/fixture-data";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import "@/features/repository/repo-workbench.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DetachedRepoWindow } from "@/features/repo-windows/DetachedRepoWindow";
import type { RepoWindowSnapshot } from "@/features/repo-windows/snapshot";
import { useRepoWindows } from "@/features/repo-windows/useRepoWindows";
import { RepositoryView } from "@/features/repository/RepositoryView";
import { applyLanguage } from "@/lib/i18n/runtime";
import { queryClient } from "@/lib/query-client";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { repositoryDocumentId } from "@/lib/stores/work-documents";
import { commitTheme } from "@/lib/theme";
import { getTransport, installTransport } from "@/lib/transport";

const params = new URLSearchParams(location.search);
const detached = params.get("window") !== "main";
const label = "repo-work-fixture";
const id = repositoryDocumentId({ repoPath: repo });
const branch = "feat/nav";
const sibling = repo + "-different";
const key = "fixture-repo-window-return";
const settings = {
  ...repoSettings,
  uiLanguage: "en" as const,
  theme: "light" as const,
  autoCheckUpdates: false,
  autoFetch: false,
  hideAi: true,
  analyticsEnabled: false,
  seenAnalyticsNotice: true,
};
const draft = (title: string) => ({
  title,
  body: "Original body",
  coAuthors: [],
  aiGenerated: false,
  amendingHash: null,
  amendingBranch: null,
});
const boot: RepoWindowSnapshot = {
  document: { repoPath: repo, repoName: "orbit-ui" },
  drafts: {
    [repo + ":" + branch]: draft("Initial checkout draft"),
    [sibling + ":" + branch]: draft("Foreign draft must never transfer"),
  },
};
type Call = { command: string; args: unknown };
const calls: Call[] = [];
const rejected: Call[] = [];
function trace(command: string, args: unknown) {
  calls.push({ command, args });
  document.documentElement.dataset.fixtureCalls = JSON.stringify(calls);
}
function refuse(command: string, args: unknown): never {
  rejected.push({ command, args });
  document.documentElement.dataset.fixtureRejected = JSON.stringify(rejected);
  throw new Error("Unexpected synthetic window boundary " + command);
}
Object.defineProperty(globalThis, "isTauri", {
  value: true,
  configurable: true,
});
mockWindows(detached ? label : "main");
mockIPC(
  async (command, args) => {
    trace(command, args);
    const a = args as Record<string, unknown>;
    switch (command) {
      case "plugin:store|load":
        return 1;
      case "plugin:store|get":
        return a.key === "settings" ? [settings, true] : [null, false];
      case "plugin:store|reload":
        return;
      case "plugin:window|set_title":
        return;
      case "plugin:app|identifier":
        return "io.github.flowforever.gitdesktop";
      case "plugin:app|version":
        return "0.15.111";
      case "record_diagnostic_event":
        return;
      case "repo_window_boot":
        if (!detached) return refuse(command, args);
        return { snapshot: boot, phase: "active" };
      case "repo_window_set_parked":
        return;
      case "repo_window_return":
        if (!detached || !a.snapshot) return refuse(command, args);
        sessionStorage.setItem(key, JSON.stringify(a.snapshot));
        return;
      case "repo_window_manifest":
        if (detached) return refuse(command, args);
        return [{ id, label, returning: params.has("recover-return") }];
      case "repo_window_read_return": {
        if (detached || a.label !== label) return refuse(command, args);
        const raw = sessionStorage.getItem(key);
        if (!raw) return refuse(command, args);
        return JSON.parse(raw);
      }
      case "repo_window_finish":
        if (detached || a.label !== label || typeof a.landed !== "boolean")
          return refuse(command, args);
        document.documentElement.dataset.fixtureFinish = String(a.landed);
        return;
      default:
        return refuse(command, args);
    }
  },
  { shouldMockEvents: true },
);
// The original synthetic read-only repository fixture serves the actual
// Git status, file list, Diff and history queries. Add only identity-aware
// native validation and trace every call. No external Git host or checkout.
const backing = getTransport();
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    trace(command, args);
    if (args?.repoPath && args.repoPath !== repo) return refuse(command, args);
    if (
      /^(git_(checkout|switch|reset|restore|stage|unstage|commit$|commit_amend|fetch|pull|push|create|delete|worktree_(add|remove|move)|merge(?!_base)|rebase|cherry_pick|revert|stash_(all|paths|pop|apply|drop)|discard))/.test(
        command,
      )
    )
      return refuse(command, args);
    switch (command) {
      case "validate_repo":
        if (args?.path !== repo) return refuse(command, args);
        return {
          root: params.has("wrong") ? sibling : repo,
          name: "orbit-ui",
        } as T;
      case "repo_origin_path":
        return {
          host: "git.example.test",
          path: "team/orbit-ui",
          authority: "git.example.test",
          provider: "gitlab",
        } as T;
      case "read_repo_branch_rules":
        return null as T;
      case "git_stash_count":
        return 0 as T;
      case "git_default_branch":
        return "master" as T;
      case "record_diagnostic_event":
      case "record_diagnostic":
        return undefined as T;
    }
    return backing.invoke<T>(command, args).catch((error) => {
      document.documentElement.dataset.fixtureUnsupported = JSON.stringify([
        ...JSON.parse(
          document.documentElement.dataset.fixtureUnsupported || "[]",
        ),
        command,
      ]);
      throw error;
    });
  },
});
queryClient.setQueryData(settingsKeys.settings, settings);
applyLanguage("en");
commitTheme(settings);
document.documentElement.dataset.appBrand = "giteverything";
window.addEventListener(
  "fixture-cancel-repo-return",
  () => void emit("repo-window-return-cancelled", label),
);
window.addEventListener("fixture-deliver-return", () => {
  void emit("repo-window-returned", label);
  void emit("repo-window-returned", label);
});
function MainWindow() {
  const view = useUiStore((s) => s.view);
  const { detach: ready } = useRepoWindows();
  return view === "repo" ? (
    <div className="flex h-dvh flex-col">
      <RepositoryView />
    </div>
  ) : (
    <main data-window-listener-ready={ready ? "true" : "false"}>
      <h1>Fixture main workspace awaiting repository return</h1>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <PanelPortalBoundary>
        {detached ? <DetachedRepoWindow /> : <MainWindow />}
        <Toaster />
      </PanelPortalBoundary>
    </TooltipProvider>
  </QueryClientProvider>,
);
