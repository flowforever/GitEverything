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
import { useTrayWorktreeNavigation } from "@/features/agent-progress/use-tray-worktree-navigation";
import { RepositoryView } from "@/features/repository/RepositoryView";
import { applyLanguage } from "@/lib/i18n/runtime";
import { queryClient } from "@/lib/query-client";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme } from "@/lib/theme";
import { getTransport, installTransport } from "@/lib/transport";

const settings = {
  ...repoSettings,
  uiLanguage: "en" as const,
  theme: "light" as const,
  autoCheckUpdates: false,
  autoFetch: false,
  hideAi: false,
  analyticsEnabled: false,
  seenAnalyticsNotice: true,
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
mockWindows("main");
const stores = new Map<
  number,
  { name: string; cache: Record<string, unknown> }
>();
mockIPC(
  async (command, args) => {
    trace(command, args);
    const a = args as Record<string, unknown>;
    switch (command) {
      case "plugin:store|load": {
        const name = String(a.path);
        const existing = [...stores].find(([, entry]) => entry.name === name);
        if (existing) return existing[0];
        const rid = stores.size + 10;
        stores.set(rid, {
          name,
          cache: name === "settings.json" ? { settings } : {},
        });
        return rid;
      }
      case "plugin:store|get": {
        const store = stores.get(Number(a.rid));
        if (!store) {
          // Existing repository fixture loads these three empty auto-save
          // stores before this receiver installs its own IPC mock (rid 1).
          if (
            a.rid === 1 &&
            ["items", "plans", "research"].includes(String(a.key))
          )
            return [null, false];
          return refuse(command, args);
        }
        return [
          store.cache[String(a.key)] ?? null,
          Object.hasOwn(store.cache, String(a.key)),
        ];
      }
      case "plugin:store|set": {
        const store = stores.get(Number(a.rid));
        if (
          !store &&
          a.rid === 1 &&
          ["items", "plans", "research"].includes(String(a.key)) &&
          Array.isArray(a.value) &&
          a.value.length === 0
        )
          return;
        // These stores hydrate empty arrays on mount; permit only this exact
        // initialization in synthetic memory, not any repo/settings mutation.
        const allowed = {
          "notifications.json": "items",
          "plans.json": "plans",
          "research.json": "research",
        } as Record<string, string>;
        if (
          !store ||
          allowed[store.name] !== a.key ||
          !Array.isArray(a.value) ||
          a.value.length !== 0
        )
          return refuse(command, args);
        store.cache[String(a.key)] = [];
        return;
      }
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
          root: repo,
          name: "orbit-ui",
        } as T;
      case "repo_origin_path":
        return {
          host: "git.example.test",
          path: "team/orbit-ui",
          authority: "git.example.test",
          provider: "gitlab",
        } as T;
      case "git_hooks_list":
        return {
          hooksPath: repo + "/.git/hooks",
          customHooksPath: false,
          manager: null,
          managerConfig: null,
          entries: [],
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
window.addEventListener("fixture-deliver-tray-event", () => {
  const path = sessionStorage.getItem("fixture-tray-open-worktree");
  if (!path) return refuse("missing synthetic native selection", {});
  void emit("tray-open-worktree", path);
});
window.addEventListener("fixture-deliver-invalid-tray-event", () => {
  void emit("tray-open-worktree", "https://invalid.example/repo");
});
function MainWindow() {
  const view = useUiStore((s) => s.view);
  const path = useUiStore((s) => s.repoPath);
  const tab = useUiStore((s) => s.repoTab);
  useTrayWorktreeNavigation(true);
  return view === "repo" ? (
    <div
      data-main-path={path}
      data-main-tab={tab}
      className="flex h-dvh flex-col"
    >
      <RepositoryView />
    </div>
  ) : (
    <main data-window-listener-ready="true">
      Main workspace awaiting tray selection
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <PanelPortalBoundary>
        <MainWindow />
        <Toaster />
      </PanelPortalBoundary>
    </TooltipProvider>
  </QueryClientProvider>,
);
