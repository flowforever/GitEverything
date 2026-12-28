import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AllWorktreesPage } from "@/features/repository/AllWorktreesPage";
import type { UserWorktree } from "@/lib/git/worktree";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { installTransport } from "@/lib/transport";
import "@/App.css";
import "@/features/repository/repo-workbench.css";

const alpha = "/synthetic/ge-alpha",
  beta = "/synthetic/ge-beta";
const dirty = alpha + "/linked/shared",
  clean = beta + "/linked/shared",
  locked = beta + "/linked/locked";
const now = 1800000000000;
const row = (
  path: string,
  branch: string,
  n: number,
  extra: Partial<UserWorktree> = {},
): UserWorktree => ({
  path,
  branch,
  head: String(n).repeat(40),
  isMain: false,
  isLocked: false,
  isDetached: false,
  lockReason: "",
  headCommitMs: now + n * 1000,
  lastActivityMs: now,
  ...extra,
});
const repos = new Map([
  [
    alpha,
    [
      row(alpha, "main", 1, { isMain: true }),
      row(dirty, "shared", 3),
      row(alpha + "/session", "GD/Session/hidden", 7),
    ],
  ],
  [
    beta,
    [
      row(beta, "main", 1, { isMain: true }),
      row(clean, "shared", 4),
      row(locked, "locked", 2, { isLocked: true }),
    ],
  ],
]);
const reads: unknown[] = [],
  writes: unknown[] = [];
Object.defineProperty(window, "geWorktreeEvidence", {
  value: () => ({
    reads: structuredClone(reads),
    writes: structuredClone(writes),
    repoPath: useUiStore.getState().repoPath,
    repoTab: useUiStore.getState().repoTab,
  }),
});
const settings = {
  ...DEFAULT_SETTINGS,
  autoCheckUpdates: false,
  recentRepos: [
    { path: alpha, name: "Alpha", lastOpenedAt: new Date(now).toISOString() },
    { path: beta, name: "Beta", lastOpenedAt: new Date(now).toISOString() },
  ],
};
mockWindows("main");
mockIPC((command) => {
  if (command === "plugin:store|load") return 1;
  if (command === "plugin:store|get") return [settings, true];
  return undefined;
});
installTransport({
  async invoke<T>(command: string, payload?: unknown): Promise<T> {
    const p = payload as {
      repoPath?: string;
      path?: string;
      prune?: boolean;
      branch?: string | null;
      force?: boolean;
      requireLinkedUnlocked?: boolean;
    };
    reads.push({ command, payload });
    switch (command) {
      case "git_worktree_list_user": {
        const rows = repos.get(p.repoPath ?? "");
        if (!rows) throw Error("unowned list");
        return structuredClone(rows) as T;
      }
      case "git_status":
        if (![alpha, beta, dirty, clean, locked].includes(p.repoPath ?? ""))
          throw Error("unowned status");
        return {
          branch: {
            name: "shared",
            detached: false,
            oid: "3".repeat(40),
            upstream: null,
            ahead: 0,
            behind: 0,
            upstreamGone: false,
            upstreamRemote: null,
            upstreamBranch: null,
            pushNameMismatch: false,
            upstreamIsRemoteDefault: null,
            pushRemote: null,
            pushBranch: null,
          },
          entries:
            p.repoPath === dirty
              ? [
                  {
                    path: "exact-dirty.txt",
                    status: "M",
                    staged: false,
                    untracked: false,
                  },
                ]
              : [],
        } as T;
      case "git_worktree_remove": {
        const expected =
          p.path === dirty
            ? {
                repoPath: alpha,
                path: dirty,
                branch: null,
                force: true,
                requireLinkedUnlocked: true,
              }
            : p.path === clean
              ? {
                  repoPath: beta,
                  path: clean,
                  branch: null,
                  force: false,
                  requireLinkedUnlocked: true,
                }
              : null;
        if (
          !expected ||
          Object.entries(expected).some(
            ([k, v]) => p[k as keyof typeof p] !== v,
          ) ||
          Object.keys(p).length !== Object.keys(expected).length
        )
          throw Error("invalid mutation scope " + JSON.stringify(p));
        writes.push(structuredClone(p));
        repos.set(
          expected.repoPath,
          repos.get(expected.repoPath)!.filter((x) => x.path !== p.path),
        );
        return {
          branchCleanup: "notRequested",
          branchTip: null,
          branchKeptLocal: null,
          branchUpstream: null,
          tipMoved: null,
        } as T;
      }
      case "validate_repo":
        if (p.path !== locked) throw Error("unexpected open");
        return { root: p.path, name: "locked" } as T;
      case "git_repo_identity":
        return (p.repoPath === dirty ? alpha : beta) as T;
      case "agent_progress_active":
        return [] as T;
      case "agent_progress_settings":
        return { scopeRoots: [], providers: [] } as T;
      case "agent_progress_read":
        return { scopeEnabled: false, events: [] } as T;
      case "record_diagnostic":
      case "record_diagnostic_event":
        return undefined as T;
      case "git_remotes":
      case "git_branches":
      case "git_remote_branches":
        return [] as T;
      default:
        throw Error("unsupported synthetic command " + command);
    }
  },
});
queryClient.setQueryData(settingsKeys.settings, settings);
useUiStore.setState({ repoPath: null, view: "welcome" });
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <main className="flex h-dvh flex-col min-h-0">
        <AllWorktreesPage />
      </main>
    </TooltipProvider>
  </QueryClientProvider>,
);
