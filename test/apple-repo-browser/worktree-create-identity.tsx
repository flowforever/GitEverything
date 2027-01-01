import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkDocumentBar } from "@/features/mywork/WorkDocumentBar";
import { RepoWorktreesPage } from "@/features/repository/RepoWorktreesPage";
import type { UserWorktree } from "@/lib/git/worktree";
import { queryClient } from "@/lib/query-client";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { getTransport, installTransport } from "@/lib/transport";
import { settings } from "./fixture-data";
import "@/App.css";
import "@/features/repository/repo-workbench.css";

const backend = getTransport(),
  owners = ["/synthetic/ge-alpha", "/synthetic/ge-beta"],
  branch = "feat/shared-e2e",
  now = 1800000000000;
const linked = (r: string) => r + "/.gitdesktop/worktrees/feat-shared-e2e";
const rootFor = (p: unknown) => owners.find((r) => p === r || p === linked(r));
const headFor = (r: string) =>
  r === owners[0] ? "a".repeat(40) : "b".repeat(40);
const row = (r: string, main: boolean): UserWorktree => ({
  path: main ? r : linked(r),
  branch: main ? "main" : branch,
  head: headFor(r),
  isMain: main,
  isDetached: false,
  isLocked: false,
  lockReason: "",
  headCommitMs: now,
  lastActivityMs: now,
});
const rows = new Map(owners.map((r) => [r, [row(r, true)]])),
  mutations: unknown[] = [],
  validations: unknown[] = [];
Object.defineProperty(window, "geCreateIdentity", {
  value: () => ({
    rows: structuredClone([...rows.entries()]),
    mutations: structuredClone(mutations),
    validations: structuredClone(validations),
    active: useUiStore.getState().repoPath,
    repoTab: useUiStore.getState().repoTab,
  }),
});
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    const r = rootFor(args?.repoPath);
    switch (command) {
      case "git_worktree_list_user":
        if (!r) throw Error("unknown owner");
        return structuredClone(rows.get(r)) as T;
      case "git_status": {
        if (!r) throw Error("unknown status owner");
        const out = await backend.invoke<{ branch: Record<string, unknown> }>(
          command,
          args,
        );
        return {
          ...out,
          branch: {
            ...out.branch,
            name: args?.repoPath === r ? "main" : branch,
            oid: headFor(r),
          },
          entries: [],
        } as T;
      }
      case "git_branches":
        if (!r) throw Error("unknown branches owner");
        return [
          { name: "main", isCurrent: args?.repoPath === r },
          { name: "release/next", isCurrent: false },
          ...(rows.get(r)!.length === 2
            ? [{ name: branch, isCurrent: args?.repoPath !== r }]
            : []),
        ] as T;
      case "git_worktree_add_user": {
        if (
          !r ||
          args?.repoPath !== r ||
          args.path !== linked(r) ||
          args.branch !== branch ||
          args.newBranch !== true ||
          args.baseRef !== "release/next" ||
          Object.keys(args).length !== 5 ||
          rows.get(r)!.length !== 1
        )
          throw Error("invalid create scope");
        mutations.push({
          payload: structuredClone(args),
          outcome: mutations.length === 0 ? "refused" : "created",
        });
        if (mutations.length === 1)
          throw {
            kind: "git",
            message: "E2E creation refused: folder already exists",
            stderr: "E2E creation refused: folder already exists",
          };
        rows.get(r)!.push(row(r, false));
        return undefined as T;
      }
      case "validate_repo": {
        const owner = rootFor(args?.path);
        if (!owner || !rows.get(owner)!.some((r) => r.path === args?.path))
          throw Error("wrong validation target");
        validations.push(structuredClone(args));
        return {
          root: args?.path,
          name: String(args?.path).split("/").at(-1),
        } as T;
      }
      case "git_repo_identity":
        if (!r) throw Error("unknown identity");
        return (r + "/.git") as T;
      case "git_default_branch":
        return "main" as T;
      default:
        return backend.invoke<T>(command, args);
    }
  },
});
queryClient.setQueryData(settingsKeys.settings, {
  ...settings,
  recentRepos: owners.map((r, i) => ({
    path: r,
    name: i ? "Beta" : "Alpha",
    lastOpenedAt: new Date(now).toISOString(),
  })),
});
const store = useUiStore.getState();
await new Promise<void>((resolve) =>
  store.openRepo(
    { root: owners[0], name: "Alpha" },
    { tab: "worktrees", onApplied: resolve },
  ),
);
await new Promise<void>((resolve) =>
  useUiStore
    .getState()
    .openRepo(
      { root: owners[1], name: "Beta" },
      { tab: "worktrees", onApplied: resolve },
    ),
);
function Workspace() {
  const repo = useUiStore((s) => s.repoPath);
  return (
    <main className="flex h-dvh flex-col min-h-0">
      <WorkDocumentBar />
      <section className="flex flex-1 min-h-0">
        {repo && <RepoWorktreesPage key={repo} repoPath={repo} />}
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Workspace />
      <Toaster />
    </TooltipProvider>
  </QueryClientProvider>,
);
