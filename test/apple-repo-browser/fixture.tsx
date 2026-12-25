// Install the offline synthetic backend before feature modules can read IPC.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { initialTab, params, repo, settings } from "./fixture-data";
import "@/App.css";
import "@/features/repository/repo-workbench.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HistoryPanel } from "@/features/history/HistoryPanel";
import { PullRequestsPanel } from "@/features/pulls/PullRequestsPanel";
import { RepoHeader } from "@/features/repository/RepoHeader";
import { RepoWorkbenchTabs } from "@/features/repository/RepoWorkbenchTabs";
import { RepoWorktreesPage } from "@/features/repository/RepoWorktreesPage";
import { TagsPanel } from "@/features/tags/TagsPanel";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";

const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});
client.setQueryData(settingsKeys.settings, settings);
useUiStore.setState({
  repoPath: repo,
  repoName: "orbit-ui",
  repoTab: initialTab,
});
localStorage.setItem(
  "gitdesktop:repo-workbench-pins-v2",
  JSON.stringify(["tags", "history"]),
);
document.documentElement.dataset.appBrand = "giteverything";
if (params.has("dark")) document.documentElement.classList.add("dark");

function Fixture() {
  const tab = useUiStore((state) => state.repoTab);
  return (
    <main className="repo-workbench flex h-full min-h-0 flex-col">
      <RepoWorkbenchTabs
        repoPath={repo}
        tab={tab}
        onSelect={(next) => useUiStore.getState().setRepoTab(next)}
        showAutomation={false}
        tools={[{ tab: "tags", label: "Tags", binding: null }]}
        taskRunning={false}
        repositoryActions={{
          groups: [],
          onToolsOpenChange: () => undefined,
          openAutomations: () => undefined,
          openAutomationHistory: () => undefined,
        }}
        renderHeader={(tools, navigation) => (
          <RepoHeader repoPath={repo} tools={tools} navigation={navigation} />
        )}
      />
      <section className="repo-workbench-split flex min-h-0 flex-1">
        {tab === "pulls" ? (
          <aside className="ge-repo-list-pane flex min-h-0 w-full flex-col">
            <PullRequestsPanel repoPath={repo} listOnly />
          </aside>
        ) : tab === "worktrees" ? (
          <RepoWorktreesPage repoPath={repo} />
        ) : tab === "history" ? (
          <aside className="ge-repo-list-pane flex min-h-0 w-[45%] flex-col">
            <HistoryPanel repoPath={repo} />
          </aside>
        ) : (
          <aside className="ge-repo-list-pane flex min-h-0 w-full flex-col">
            <TagsPanel repoPath={repo} listOnly />
          </aside>
        )}
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <TooltipProvider>
      <Fixture />
    </TooltipProvider>
  </QueryClientProvider>,
);
