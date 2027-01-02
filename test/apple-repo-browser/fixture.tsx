// Install the offline synthetic backend before feature modules can read IPC.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useGlassRouteFade } from "@/components/glass-motion";
import { AppBackgroundShell } from "@/features/appearance/AppBackgroundShell";
import {
  confirmDemoEdit,
  demoPaths,
  initialTab,
  params,
  railNavigation,
  repo,
  secondRepo,
  settings,
} from "./fixture-data";
import "@/App.css";
// Match the app entry point: vendor Diff CSS follows App.css.
import "@git-diff-view/react/styles/diff-view.css";
import "@/features/repository/repo-workbench.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ActivityDock } from "@/features/activity/ActivityDock";
import type { AgentFollowHighlight } from "@/features/agent-progress/use-follow-latest";
import { CommitBox } from "@/features/commit/CommitBox";
import { DiffViewer } from "@/features/diff/DiffViewer";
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
import { queryClient } from "@/lib/query-client";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import {
  documentId,
  focusedRepositoryDocument,
  focusedWorkDocument,
  repositoryDocumentId,
} from "@/lib/stores/work-documents";
import { commitTheme } from "@/lib/theme";

const docs = params.has("docs");
const historyScroll = params.has("history-scroll");
// Visual matrix uses the real repository view for all tab/layout combinations.
const visualMatrix = params.has("visual-matrix");
const RealRepository = lazy(() =>
  import("@/features/repository/RepositoryView").then(({ RepositoryView }) => ({
    default: RepositoryView,
  })),
);
function RepositoryFixture({
  titlebarHost,
}: {
  titlebarHost?: HTMLElement | null;
} = {}) {
  return historyScroll || visualMatrix ? (
    <Suspense fallback={null}>
      <RealRepository titlebarHost={titlebarHost} />
    </Suspense>
  ) : (
    <Fixture titlebarHost={titlebarHost} />
  );
}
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
  JSON.stringify(
    params.has("repo-toolbar-overflow")
      ? ["tags", "history", "open-editor"]
      : ["tags", "history"],
  ),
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
      vertical:
        !(historyScroll || visualMatrix) ||
        params.get("layout") !== "horizontal",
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
        if (railNavigation) {
          const current = useUiStore.getState().workDocuments;
          const other = { repoPath: secondRepo, repoName: "orbit-other" };
          const review = {
            host: "git.example.test",
            repoFullName: "demo/orbit-ui",
            number: 42,
            title: "Synthetic review",
            repoPath: repo,
            repoName: "orbit-ui",
          };
          useUiStore.setState({
            workDocuments: {
              ...current,
              repositories: [...(current.repositories ?? []), other],
              documents: [...current.documents, review],
              order: [
                ...(current.order ?? []),
                repositoryDocumentId(other),
                documentId(review),
              ],
            },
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

function Fixture({ titlebarHost }: { titlebarHost?: HTMLElement | null } = {}) {
  const tab = useUiStore((state) => state.repoTab);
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
      data-docs-repo-tab={docs ? tab : undefined}
      data-docs-selected-file={docs ? (selectedFile?.path ?? "") : undefined}
      data-docs-selected-commit={docs ? (commit ?? "") : undefined}
    >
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
          <RepoHeader
            repoPath={repo}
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
          <RepoWorktreesPage repoPath={repo} />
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
  const focusedRepo = useUiStore(focusedRepositoryDocument);
  const focusedReview = useUiStore(focusedWorkDocument);
  const layout = useWorkTabLayout();
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const visualHorizontal = visualMatrix && !layout.vertical;
  const titlebarHost = visualHorizontal ? null : host;
  return (
    <PanelPortalBoundary>
      <AppBackgroundShell className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
        {!visualHorizontal && (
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
        )}
        <div
          className={
            visualHorizontal
              ? "contents"
              : "gd-desktop-frame flex min-h-0 flex-1"
          }
          data-fixture-visual-matrix={visualMatrix ? "repo" : undefined}
        >
          <WorkDocumentBar
            vertical={!(historyScroll || visualMatrix) || layout.vertical}
            collapsed={layout.railCollapsed}
            railWidth={layout.railWidth}
            onResizeRail={layout.setRailWidth}
            onSwitchLayout={layout.cycleLayout}
            activityControl={visualHorizontal ? <ActivityDock /> : undefined}
          />
          <div
            className={`gd-desktop-content flex min-h-0 min-w-0 flex-1 flex-col overflow-clip${visualMatrix && layout.vertical ? " isolate" : ""}`}
          >
            {/* Rail-only fixture mirrors App's conditional/keyed repository ownership;
                the real WorkDocumentBar still performs its normal checkout proof. */}
            {railNavigation ? (
              focusedRepo && !focusedReview ? (
                <div
                  className="flex min-h-0 flex-1 flex-col"
                  data-rail-navigation-repo={focusedRepo}
                >
                  <RepositoryFixture
                    key={focusedRepo}
                    titlebarHost={titlebarHost}
                  />
                </div>
              ) : (
                <div data-rail-navigation-away={focusedReview ?? "workspace"} />
              )
            ) : (
              <RepositoryFixture titlebarHost={titlebarHost} />
            )}
          </div>
        </div>
      </AppBackgroundShell>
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
          <RepositoryFixture titlebarHost={host} />
        </div>
      </div>
    </PanelPortalBoundary>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <TooltipProvider>
      {detached ? (
        <DetachedRepoFixture />
      ) : docs ? (
        <DocsShell />
      ) : (
        <RepositoryFixture />
      )}
    </TooltipProvider>
  </QueryClientProvider>,
);
