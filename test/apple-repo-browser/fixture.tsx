// Install the offline synthetic backend before feature modules can read IPC.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useGlassRouteFade } from "@/components/glass-motion";
import {
  confirmDemoEdit,
  demoPaths,
  initialTab,
  params,
  repo,
  settings,
} from "./fixture-data";
import "@/App.css";
// Match the app entry point: vendor Diff CSS follows App.css.
import "@git-diff-view/react/styles/diff-view.css";
import "@/features/repository/repo-workbench.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ActivityDock } from "@/features/activity/ActivityDock";
import type { AgentFollowHighlight } from "@/features/agent-progress/use-follow-latest";
import { CommitBox } from "@/features/commit/CommitBox";
import { BranchDiffView } from "@/features/compare/BranchDiffView";
import { ComparePanel } from "@/features/compare/ComparePanel";
import { DiffViewer } from "@/features/diff/DiffViewer";
import { CommitDetailView } from "@/features/history/CommitDetailView";
import { HistoryPanel } from "@/features/history/HistoryPanel";
import {
  type HistoryChangesSelection,
  HistoryWorkspaceDetail,
} from "@/features/history/HistoryWorkspaceDetail";
import {
  VerticalWorkTitleBar,
  WorkDocumentBar,
} from "@/features/mywork/WorkDocumentBar";
import { useWorkTabLayout } from "@/features/mywork/work-tab-layout";
import { PullRequestsPanel } from "@/features/pulls/PullRequestsPanel";
import { ChangesPanel } from "@/features/repository/ChangesPanel";
import { RepoHeader } from "@/features/repository/RepoHeader";
import { RepoWorkbenchTabs } from "@/features/repository/RepoWorkbenchTabs";
import { RepoWorktreesPage } from "@/features/repository/RepoWorktreesPage";
import { DetachedWindowChrome } from "@/features/review-windows/DetachedWindowChrome";
import { TagsPanel } from "@/features/tags/TagsPanel";
import { useRepoStatus } from "@/lib/git/queries";
import { queryClient } from "@/lib/query-client";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme } from "@/lib/theme";

const docs = params.has("docs");
const detached = params.has("detached");
if (detached && params.get("platform") === "mac")
  document.documentElement.dataset.reviewMac = "";
const client = docs
  ? queryClient
  : new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
if (docs) {
  commitTheme(settings);
  if (params.has("palette"))
    document.documentElement.dataset.appBrand = "giteverything";
  localStorage.setItem(
    "giteverything.work-tab-layout",
    JSON.stringify({
      vertical: true,
      railCollapsed: params.get("layout") === "compact",
      railWidth: 216,
      queuesCollapsed: false,
    }),
  );
  const store = useUiStore.getState();
  // The production view transition applies its own tab/selection reset.
  // Set the requested tab atomically and select the file only after landing.
  store.openRepo(
    { root: repo, name: "orbit-ui" },
    {
      tab: initialTab,
      onApplied: () => {
        if (initialTab === "changes") {
          useUiStore.getState().selectFile({
            path: demoPaths[1],
            staged: false,
            untracked: false,
          });
        }
        document.documentElement.dataset.docsOpenApplied = "true";
      },
    },
  );
  // CDP dispatches only a synthetic backend observation. Production hooks
  // own selection, Git status confirmation and activity highlighting.
  window.addEventListener("docs-confirm-edit", (event) => {
    confirmDemoEdit((event as CustomEvent<string>).detail);
    void client.invalidateQueries({
      queryKey: ["agent-progress", "events", repo],
    });
  });
}

// Match RepositoryView's real Compare route: the picker owns the UI store's
// target; the detail component uses that target and the actual status branch.
function CompareFixtureRoute() {
  const status = useRepoStatus(repo);
  const compareBranch = useUiStore((state) => state.compareBranch);
  const compareCommit = useUiStore((state) => state.compareCommitHash);
  const currentName = status.data?.branch?.name;
  return (
    <>
      <aside className="ge-repo-list-pane flex min-h-0 w-80 shrink-0 flex-col">
        <ComparePanel repoPath={repo} />
      </aside>
      <div className="ge-repo-detail-pane min-h-0 min-w-0 flex-1">
        {compareCommit ? (
          <CommitDetailView repoPath={repo} hash={compareCommit} />
        ) : compareBranch && currentName && compareBranch !== currentName ? (
          <BranchDiffView
            repoPath={repo}
            base={compareBranch}
            compare={currentName}
          />
        ) : null}
      </div>
    </>
  );
}

function Fixture({ titlebarHost }: { titlebarHost?: HTMLElement | null } = {}) {
  const tab = useUiStore((state) => state.repoTab);
  const currentPath = useUiStore((state) => state.repoPath);
  const renderedRepo = params.has("worktree-create-e2e")
    ? (currentPath ?? repo)
    : repo;
  const motionContent = useRef<HTMLElement>(null);
  useGlassRouteFade(motionContent, tab);
  const commit = useUiStore((state) => state.selectedCommitHash);
  const selectedFile = useUiStore((state) => state.selectedFile);
  const [highlight, setHighlight] = useState<AgentFollowHighlight | null>(null);
  const [historyChanges, setHistoryChanges] =
    useState<HistoryChangesSelection | null>(null);
  const historyDiffOpen = historyChanges?.hash === commit && !!commit;

  return (
    <main
      className="repo-workbench flex h-full min-h-0 flex-col"
      data-worktree-active-path={
        params.has("worktree-create-e2e") ? renderedRepo : undefined
      }
      data-docs-repo-tab={docs ? tab : undefined}
      data-docs-selected-file={docs ? (selectedFile?.path ?? "") : undefined}
      data-docs-selected-commit={docs ? (commit ?? "") : undefined}
    >
      <RepoWorkbenchTabs
        repoPath={renderedRepo}
        tab={tab}
        onSelect={(next) => useUiStore.getState().setRepoTab(next)}
        showAutomation={false}
        tools={[
          { tab: "tags", label: "Tags", binding: null },
          ...(params.has("compare-e2e")
            ? [{ tab: "compare" as const, label: "Compare", binding: null }]
            : []),
        ]}
        taskRunning={false}
        repositoryActions={{
          groups: [],
          onToolsOpenChange: () => undefined,
          openAutomations: () => undefined,
          openAutomationHistory: () => undefined,
        }}
        renderHeader={(tools, navigation) => (
          <RepoHeader
            repoPath={renderedRepo}
            tools={tools}
            navigation={navigation}
            titlebarHost={titlebarHost}
          />
        )}
      />
      <section
        ref={motionContent}
        className="repo-workbench-split flex min-h-0 flex-1"
      >
        {tab === "changes" ? (
          <>
            <aside className="ge-repo-list-pane flex min-h-0 w-80 shrink-0 flex-col">
              <ChangesPanel
                repoPath={repo}
                active
                onFollowHighlight={setHighlight}
              />
              {params.has("git-mutation") && <CommitBox repoPath={repo} />}
            </aside>
            <div className="ge-repo-detail-pane min-h-0 min-w-0 flex-1">
              <DiffViewer
                repoPath={repo}
                followHighlight={highlight}
                browsingRows={docs ? null : undefined}
              />
            </div>
          </>
        ) : tab === "pulls" ? (
          <aside className="ge-repo-list-pane flex min-h-0 w-full flex-col">
            <PullRequestsPanel repoPath={repo} listOnly />
          </aside>
        ) : tab === "worktrees" ? (
          <RepoWorktreesPage repoPath={renderedRepo} />
        ) : tab === "compare" && params.has("compare-e2e") ? (
          <CompareFixtureRoute />
        ) : tab === "history" ? (
          <>
            <aside
              className={`ge-repo-list-pane flex min-h-0 flex-col ${historyDiffOpen ? "w-[32%]" : "w-[64%]"}`}
            >
              <HistoryPanel repoPath={repo} />
            </aside>
            {commit && (
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <HistoryWorkspaceDetail
                  repoPath={repo}
                  hash={commit}
                  currentHash={commit}
                  changes={historyChanges}
                  onChange={setHistoryChanges}
                />
              </div>
            )}
          </>
        ) : (
          <aside className="ge-repo-list-pane flex min-h-0 w-full flex-col">
            <TagsPanel repoPath={repo} listOnly />
          </aside>
        )}
      </section>
    </main>
  );
}
function DocsShell() {
  const layout = useWorkTabLayout();
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  return (
    <PanelPortalBoundary>
      <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
        <VerticalWorkTitleBar
          native={false}
          collapsed={layout.railCollapsed}
          title=""
          workspaceHeaderKey="fixture-repo"
          onWorkspaceHeaderHost={setHost}
          bindings={new Map()}
          onSwitchLayout={layout.cycleLayout}
          dockDragActive={false}
          activityControl={<ActivityDock />}
        />
        <div className="gd-desktop-frame flex min-h-0 flex-1">
          <WorkDocumentBar
            vertical={true}
            collapsed={layout.railCollapsed}
            railWidth={layout.railWidth}
            onResizeRail={layout.setRailWidth}
            onSwitchLayout={layout.cycleLayout}
          />
          <div className="gd-desktop-content flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
            <Fixture titlebarHost={host} />
          </div>
        </div>
      </div>
    </PanelPortalBoundary>
  );
}

function DetachedRepoFixture() {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  return (
    <PanelPortalBoundary>
      <div
        className="flex h-dvh min-w-0 flex-col overflow-hidden"
        data-detached-fixture
      >
        <DetachedWindowChrome
          onToolbarHost={setHost}
          disabled={false}
          onDock={() => {
            document.documentElement.dataset.fixtureDocked = "true";
          }}
        />
        <div className="flex min-h-0 flex-1 flex-col">
          <Fixture titlebarHost={host} />
        </div>
      </div>
    </PanelPortalBoundary>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <TooltipProvider>
      {(params.has("sync-e2e") ||
        params.has("branch-stash-e2e") ||
        params.has("worktree-create-e2e")) && (
        <Toaster
          position="bottom-right"
          closeButton
          theme={params.get("palette") === "dark" ? "dark" : "light"}
        />
      )}
      {detached ? <DetachedRepoFixture /> : docs ? <DocsShell /> : <Fixture />}
    </TooltipProvider>
  </QueryClientProvider>,
);
