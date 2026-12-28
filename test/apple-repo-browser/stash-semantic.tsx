import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import { ConfirmDialogHost } from "@/components/confirm-dialog-host";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ChangesPanel } from "@/features/repository/ChangesPanel";
import { RepoHeader } from "@/features/repository/RepoHeader";
import { queryClient } from "@/lib/query-client";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { getTransport, installTransport } from "@/lib/transport";
import { demoPaths, settings } from "./fixture-data";
import "@/App.css";
import "@/features/repository/repo-workbench.css";

const repo = "/synthetic/orbit-ui",
  backend = getTransport(),
  one = demoPaths[0],
  other = demoPaths[1],
  newSha = "a".repeat(40),
  oldSha = "b".repeat(40);
const dirty = [one, other].map((path) => ({
  path,
  staged: null,
  unstaged: "modified",
}));
let entries = structuredClone(dirty),
  stashes = [
    {
      sha: oldSha,
      index: 0,
      message: "Exact older stash",
      date: "2026-01-01T00:00:00Z",
    },
  ];
const trace: unknown[] = [];
Object.defineProperty(window, "geStashSemantic", {
  value: () => ({
    entries: structuredClone(entries),
    stashes: structuredClone(stashes),
    trace: structuredClone(trace),
  }),
});
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    const guard = () => {
      if (args?.repoPath !== repo) throw Error("wrong stash checkout");
    };
    switch (command) {
      case "git_status": {
        guard();
        const original = await backend.invoke<Record<string, unknown>>(
          command,
          args,
        );
        return { ...original, entries: structuredClone(entries) } as T;
      }
      case "git_stash_list":
        guard();
        return structuredClone(stashes) as T;
      case "git_stash_count":
        guard();
        return stashes.length as T;
      case "git_orphaned_stashes":
        guard();
        return [] as T;
      case "git_orphaned_stash_files":
        guard();
        if (!stashes.some((s) => s.sha === args?.sha))
          throw Error("wrong stash preview");
        return (args?.sha === newSha ? [one, other] : [other]).map((path) => ({
          path,
          added: 4,
          deleted: 2,
          isBinary: false,
          binaryKind: null,
          untracked: false,
        })) as T;
      case "git_orphaned_stash_file_diff":
        guard();
        if (
          !stashes.some((s) => s.sha === args?.sha) ||
          ![one, other].includes(args?.filePath as typeof one | typeof other)
        )
          throw Error("wrong exact stash diff");
        return backend.invoke<T>("git_diff_file", args);
      case "git_stash_all":
        guard();
        if (stashes.length !== 1 || entries.length !== 2)
          throw Error("unexpected stash create");
        trace.push({ command, args, outcome: "created" });
        stashes = [
          {
            sha: newSha,
            index: 0,
            message: "Exact new stash",
            date: "2026-01-02T00:00:00Z",
          },
          { ...stashes[0], index: 1 },
        ];
        entries = [];
        return undefined as T;
      case "git_stash_apply":
        guard();
        if (args?.index !== 0 || stashes[0]?.sha !== newSha)
          throw Error("wrong stash target");
        if (entries.length > 0) {
          trace.push({ command, args, outcome: "refused" });
          throw {
            kind: "git",
            message: "Synthetic stash conflict: both stashes retained",
            stderr: "Synthetic stash conflict: both stashes retained",
          };
        }
        entries = structuredClone(dirty);
        trace.push({
          command,
          args,
          outcome: args?.pop ? "popped" : "applied",
        });
        if (args?.pop === true) stashes = [{ ...stashes[1], index: 0 }];
        return undefined as T;
      case "git_discard_paths":
        guard();
        if (
          JSON.stringify(args?.paths) !==
          JSON.stringify([{ path: one, untracked: false }])
        )
          throw Error("wrong discard file");
        entries = entries.filter((x) => x.path !== one);
        trace.push({ command, args, outcome: "discarded-one" });
        return undefined as T;
      case "git_discard_all":
        guard();
        if (entries.length !== 1 || entries[0].path !== other)
          throw Error("wrong discard scope");
        entries = [];
        trace.push({ command, args, outcome: "discarded-rest" });
        return undefined as T;
      default:
        return backend.invoke<T>(command, args);
    }
  },
});
queryClient.setQueryData(settingsKeys.settings, settings);
useUiStore.setState({
  repoPath: repo,
  repoName: "orbit-ui",
  repoTab: "changes",
});
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <main className="flex h-dvh flex-col min-h-0">
        <RepoHeader repoPath={repo} />
        <section className="flex flex-1 min-h-0">
          <div className="w-96 flex min-h-0 flex-col">
            <ChangesPanel repoPath={repo} active />
          </div>
        </section>
      </main>
      <ConfirmDialogHost />
      <Toaster />
    </TooltipProvider>
  </QueryClientProvider>,
);
