import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import { ConfirmDialogHost } from "@/components/confirm-dialog-host";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HistoryPanel } from "@/features/history/HistoryPanel";
import { RepoHeader } from "@/features/repository/RepoHeader";
import { queryClient } from "@/lib/query-client";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { getTransport, installTransport } from "@/lib/transport";
import { settings } from "./fixture-data";
import "@/App.css";
import "@/features/repository/repo-workbench.css";

const repo = "/synthetic/orbit-ui";

const backend = getTransport(),
  target = "6d1ea77".padEnd(40, "1");
const attempts: unknown[] = [];
const dirty = new URLSearchParams(location.search).get("checkout") === "dirty";
const dirtyEntries = [
  { path: "src/navigation/source-map.ts", staged: null, unstaged: "modified" },
];
let detached = false;
let lastStatus: unknown;
Object.defineProperty(window, "geDetachedEvidence", {
  value: () => ({
    attempts: structuredClone(attempts),
    detached,
    lastStatus: structuredClone(lastStatus),
  }),
});
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (command === "git_checkout_commit") {
      if (
        !args ||
        Object.keys(args).length !== 2 ||
        args.repoPath !== repo ||
        args.hash !== target
      )
        throw Error("wrong checkout scope");
      attempts.push(structuredClone(args));
      if (dirty)
        throw Error(
          "Synthetic dirty checkout refusal: local changes would be overwritten",
        );
      detached = true;
      return undefined as T;
    }
    if (command === "git_status") {
      const status = await backend.invoke<{
        branch: Record<string, unknown>;
        entries: unknown[];
      }>(command, args);
      lastStatus = !detached
        ? { ...status, entries: dirty ? dirtyEntries : [] }
        : {
            ...status,
            branch: {
              ...status.branch,
              name: null,
              detached: true,
              oid: target,
              upstream: null,
              ahead: 0,
              behind: 0,
            },
            entries: [],
          };
      return structuredClone(lastStatus) as T;
    }
    return backend.invoke<T>(command, args);
  },
});
queryClient.setQueryData(settingsKeys.settings, settings);
useUiStore.setState({
  repoPath: repo,
  repoName: "orbit-ui",
  repoTab: "history",
});
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <main className="flex h-dvh flex-col min-h-0">
        <RepoHeader repoPath={repo} />
        <div className="flex min-h-0 flex-1 flex-col">
          <HistoryPanel repoPath={repo} />
        </div>
      </main>
      <ConfirmDialogHost />
      <Toaster />
    </TooltipProvider>
  </QueryClientProvider>,
);
