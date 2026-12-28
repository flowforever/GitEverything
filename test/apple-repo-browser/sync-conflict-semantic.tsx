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
  localTip = "a".repeat(40),
  remoteTip = "b".repeat(40);
const dirty = [{ path: other, staged: null, unstaged: "modified" }];
let entries = structuredClone(dirty),
  merging = false;
const trace: unknown[] = [];
Object.defineProperty(window, "geSyncConflict", {
  value: () => ({
    entries: structuredClone(entries),
    merging,
    localTip,
    remoteTip,
    trace: structuredClone(trace),
  }),
});
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    const guard = () => {
      if (args?.repoPath !== repo) throw Error("wrong sync checkout");
    };
    switch (command) {
      case "git_status": {
        guard();
        const original = await backend.invoke<{
          branch: Record<string, unknown>;
        }>(command, args);
        return {
          ...original,
          branch: { ...original.branch, oid: localTip, ahead: 1, behind: 1 },
          entries: structuredClone(entries),
        } as T;
      }
      case "git_op_state":
        guard();
        return {
          merging,
          rebasing: false,
          cherryPicking: false,
          reverting: false,
          editPaused: false,
          rebaseStop: null,
        } as T;
      case "git_branch_rewrite_status":
        guard();
        return {
          remoteRewritten: false,
          localOnly: 1,
          remoteOnly: 1,
          patchEqual: 0,
          upstream: "origin/feat/nav",
          upstreamTip: remoteTip,
          localTip,
        } as T;
      case "git_remote_url":
      case "git_remote_push_url":
        guard();
        return "https://git.example.test/team/orbit-ui.git" as T;
      case "git_remote_branches":
        return [
          {
            name: "feat/nav",
            remote: "origin",
            lastCommitDate: "2026-01-01T00:00:00Z",
          },
        ] as T;
      case "git_remotes":
        return ["origin"] as T;
      case "git_pull":
        guard();
        if (args?.mode !== "merge" || merging || entries.length !== 1)
          throw Error("unexpected sync mutation");
        trace.push({ command, args, outcome: "conflict" });
        merging = true;
        entries = [
          { path: one, staged: "conflicted", unstaged: "conflicted" },
          ...structuredClone(dirty),
        ];
        throw {
          kind: "git",
          message: "Synthetic merge conflict: resolve or abort",
          stderr: "Synthetic merge conflict: resolve or abort",
        };
      case "git_op_abort":
        guard();
        if (args?.op !== "merge" || !merging) throw Error("wrong operation");
        trace.push({ command, args, outcome: "aborted" });
        merging = false;
        entries = structuredClone(dirty);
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
