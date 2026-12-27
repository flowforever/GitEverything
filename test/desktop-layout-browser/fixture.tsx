import { QueryClientProvider } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useGlassRouteFade } from "@/components/glass-motion";
import { useClipboardMergeRequest } from "@/features/mywork/useClipboardMergeRequest";
import { WatchMrDialog } from "@/features/mywork/WatchMrDialog";
import { TabPanel } from "@/features/repository/TabPanel";
import { useModalGateOpen } from "@/lib/hotkeys/modal-gate";
import { cloneMeta, demoWatches, repos, rows } from "./fixture-data";
import "@/App.css";
// Match the app entry point: vendor Diff CSS follows App.css.
import "@git-diff-view/react/styles/diff-view.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ActivityDock } from "@/features/activity/ActivityDock";
import { HelpScreen } from "@/features/help/HelpScreen";
import { IssuesPanel } from "@/features/issues/IssuesPanel";
import { RemoteIssueView } from "@/features/issues/RemoteIssueView";
import { MyWorkScreen, WorkQueuesFlyout } from "@/features/mywork/MyWorkScreen";
import {
  VerticalWorkTitleBar,
  WorkDocumentBar,
  type WorkQueueFlyoutHost,
} from "@/features/mywork/WorkDocumentBar";
import { useWorkTabLayout } from "@/features/mywork/work-tab-layout";
import { AllWorktreesPage } from "@/features/repository/AllWorktreesPage";
import { usePickAndOpenRepo } from "@/features/repository/useOpenRepoByPath";
import { SettingsScreen } from "@/features/settings/SettingsScreen";
import { ShortcutsDialog } from "@/features/shortcuts/ShortcutsDialog";
import { PreviewUpdateNotice } from "@/features/updates/PreviewUpdateNotice";
import { CloneRepoDialog } from "@/features/welcome/CloneRepoDialog";
import { WelcomeScreen } from "@/features/welcome/WelcomeScreen";
import { useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { pushNotification } from "@/lib/stores/notifications";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme, THEME_ORDER } from "@/lib/theme";

const params = new URLSearchParams(location.search);
const page = params.get("page") ?? "mywork";
const mode = params.get("layout") ?? "vertical";
const docs = params.has("docs");
const issueRoute = params.has("issue-route");
const issueFallback = params.has("issue-fallback");
const navDemo = params.has("repo-nav-demo");
const openCloneDemo = params.has("open-clone-e2e");
const reviewDemo = params.has("review-identity-demo");
const settingsPanel =
  (
    [
      "general",
      "appearance",
      "keyboard",
      "about",
      "ai",
      "mcp-servers",
      "commands",
      "automations",
      "agent-integrations",
    ] as const
  ).find((panel) => panel === params.get("panel")) ?? "appearance";
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  autoCheckUpdates: false,
  recentRepos: repos,
  myWorkWatchedMergeRequests: demoWatches,
  seenGuideNudge: true,
  ...(params.has("folder-grid") && {
    externalEditor: "code",
    externalEditorName: "Visual Studio Code",
  }),
  ...(params.has("repo-actions-demo") && {
    terminal: "system",
    terminalPath: "",
    terminalCommand: "",
  }),
  ...(params.has("mentioned") && { myWorkTeamLabels: ["fixture-team"] }),
  theme:
    THEME_ORDER.find((t) => t === params.get("palette")) ??
    (params.get("dark") === "1" ? ("dark" as const) : ("light" as const)),
};
if (!(params.has("loading") && page === "repositories"))
  queryClient.setQueryData(settingsKeys.settings, settings);
queryClient.setQueryData(
  ["repo-owners", repos.map((repo) => repo.path).sort()],
  repos.map((repo) => ({
    ...repo,
    originPath: reviewDemo
      ? cloneMeta.find((m) => m.path === repo.path)?.origin
      : `${repo.owner}/${repo.repoName}`,
    originAuthority: reviewDemo
      ? cloneMeta.find((m) => m.path === repo.path)?.authority
      : repo.host,
  })),
);
commitTheme(settings);
document.documentElement.dataset.appBrand = "giteverything";
localStorage.setItem(
  "giteverything.work-tab-layout",
  JSON.stringify({
    vertical: mode !== "horizontal",
    railCollapsed: mode === "compact",
    railWidth: 216,
    queuesCollapsed: false,
  }),
);

if (params.has("activity")) {
  pushNotification({
    kind: "checks-passed",
    tone: "success",
    title: "Pipeline passed",
    subtitle: "Workspace navigation",
    repoPath: repos[0].path,
    repoName: repos[0].name,
  });
  pushNotification({
    kind: "pr-comment",
    tone: "info",
    title: "New review comment",
    subtitle: "Review file layout",
    repoPath: repos[0].path,
    repoName: repos[0].name,
  });
}
const store = useUiStore.getState();
const startingRepo = reviewDemo ? repos.at(-1)! : navDemo ? repos[1] : repos[0];
if (!issueFallback)
  store.openRepo({ root: startingRepo.path, name: startingRepo.name });
for (const item of navDemo || reviewDemo || issueFallback
  ? []
  : rows.slice(0, 3)) {
  const repo = repos.find((candidate) => candidate.name === item.repoName)!;
  store.openPr({
    kind: "remote",
    ref: String(item.number),
    repoPath: repo.path,
    repoName: repo.name,
    section: "conversation",
    document: {
      host: item.host,
      repoFullName: item.repoFullName,
      number: item.number,
      title: item.title,
      repoPath: repo.path,
      repoName: repo.name,
      url: item.url,
    },
  });
}
if (params.has("tabfit")) {
  for (const [number, title] of [
    [701, "Fix typo"],
    [
      702,
      "Refine the long title for this merge request so that an active tab must truncate when its content reaches the bounded rail width. ".repeat(
        3,
      ),
    ],
    [703, "Update docs"],
  ] as const) {
    store.addBackgroundWorkDocument({
      host: "git.example.test",
      repoFullName: "demo/orbit-ui",
      number,
      title,
      repoPath: repos[0].path,
      repoName: repos[0].name,
      url: `https://git.example.test/demo/orbit-ui/-/merge_requests/${number}`,
    });
  }
}
if (page === "settings") store.openSettings(settingsPanel);
else if (page === "mywork") store.openMyWork();
else if (page === "help") store.openHelp();
else if (page === "all-worktrees") store.openAllWorktrees();
else store.openRepositories();
if (issueRoute) store.setWorkCategory("issues");

function WatchClipboardHarness() {
  const blocked = useModalGateOpen();
  const { proposal, dismiss } = useClipboardMergeRequest(true, blocked, repos);
  return proposal ? (
    <WatchMrDialog
      open
      initial={proposal}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
    />
  ) : null;
}

// Reproduce App's action wiring, not the implementation: actual Welcome
// buttons dispatch to the same production picker hook and clone dialog.
function OpenCloneActions() {
  const pickAndOpen = usePickAndOpenRepo();
  const [cloneOpen, setCloneOpen] = useState(false);
  const blocked = useModalGateOpen();
  useHotkeyAction("add-local-repository", pickAndOpen, !blocked && !cloneOpen);
  useHotkeyAction("clone-repository", () => setCloneOpen(true), !blocked);
  return (
    <>
      <CloneRepoDialog open={cloneOpen} onOpenChange={setCloneOpen} />
      <Toaster position="bottom-right" closeButton />
    </>
  );
}
function Fixture() {
  const liveView = useUiStore((s) => s.view);
  const liveRepo = useUiStore((s) => s.repoPath);
  const liveTab = useUiStore((s) => s.repoTab);
  const selectedDoc = useUiStore((s) =>
    s.workDocuments.documents.find(
      (d) =>
        s.workDocuments.activeId ===
        JSON.stringify([d.host.toLowerCase(), d.repoFullName, d.number]),
    ),
  );
  const selectedIssue = useUiStore((s) => s.selectedIssue);
  const issueOpened =
    issueRoute && liveView === "repo" && liveTab === "issues" && liveRepo;
  const motion = params.has("motion");
  const activePage = motion
    ? liveView === "welcome"
      ? "repositories"
      : liveView
    : page;
  const motionContent = useRef<HTMLDivElement>(null);
  useGlassRouteFade(motionContent, activePage);
  const layout = useWorkTabLayout();
  const [titlebarHost, setTitlebarHost] = useState<HTMLDivElement | null>(null);
  const [queueFlyoutHost, setQueueFlyoutHost] =
    useState<WorkQueueFlyoutHost | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(
    docs && params.get("docs") === "shortcuts",
  );
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          {params.has("watch") && <WatchClipboardHarness />}
          {openCloneDemo && <OpenCloneActions />}
          {/* About borrows the actual app-wide updater context. Only enable
              its native synthetic no-update fixture for documentation. */}
          <PreviewUpdateNotice
            enabled={
              docs && activePage === "settings" && settingsPanel === "about"
            }
            forkStable
          >
            <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
              {layout.vertical && (
                <VerticalWorkTitleBar
                  native={false}
                  collapsed={layout.railCollapsed}
                  title=""
                  workspaceHeaderKey={
                    activePage === "mywork" ||
                    activePage === "repositories" ||
                    activePage === "help" ||
                    activePage === "all-worktrees"
                      ? activePage
                      : null
                  }
                  onWorkspaceHeaderHost={setTitlebarHost}
                  bindings={new Map()}
                  onSwitchLayout={layout.cycleLayout}
                  dockDragActive={false}
                  activityControl={<ActivityDock />}
                />
              )}
              <div
                className={
                  layout.vertical
                    ? "gd-desktop-frame flex min-h-0 flex-1"
                    : "contents"
                }
              >
                <WorkDocumentBar
                  vertical={layout.vertical}
                  collapsed={layout.railCollapsed}
                  railWidth={layout.railWidth}
                  onResizeRail={layout.setRailWidth}
                  onSwitchLayout={layout.cycleLayout}
                  onQueueFlyoutHost={setQueueFlyoutHost}
                  activityControl={
                    !layout.vertical ? <ActivityDock /> : undefined
                  }
                />
                <div
                  ref={motionContent}
                  className={`gd-desktop-content flex min-h-0 min-w-0 flex-1 flex-col overflow-clip${layout.vertical ? " isolate" : ""}`}
                >
                  {reviewDemo &&
                  liveView === "repo" &&
                  liveRepo &&
                  selectedDoc ? (
                    <div
                      data-fixture-review-landing={liveRepo}
                      data-fixture-review-url={selectedDoc.url}
                      data-fixture-review-checkout={selectedDoc.repoPath}
                    >
                      Review opened: {selectedDoc.title}
                    </div>
                  ) : (navDemo || openCloneDemo) &&
                    liveView === "repo" &&
                    liveRepo ? (
                    <div
                      data-fixture-actual-repo-landing={liveRepo}
                      data-fixture-actual-repo-tab={liveTab}
                    >
                      Checkout opened: {liveRepo}
                    </div>
                  ) : issueOpened ? (
                    <div
                      className="flex min-h-0 flex-1 gap-2 p-2"
                      data-fixture-issue-repository={issueOpened}
                    >
                      <div className="flex w-[300px] min-h-0 flex-col overflow-hidden rounded-xl border">
                        <IssuesPanel repoPath={issueOpened} />
                      </div>
                      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border">
                        {selectedIssue?.kind === "remote" && (
                          <RemoteIssueView
                            repoPath={issueOpened}
                            number={Number(selectedIssue.id)}
                          />
                        )}
                      </div>
                    </div>
                  ) : motion ? (
                    <>
                      <TabPanel active={activePage === "mywork"}>
                        <MyWorkScreen
                          active={activePage === "mywork"}
                          titlebarHost={
                            activePage === "mywork" && layout.vertical
                              ? titlebarHost
                              : null
                          }
                          verticalTabs={layout.vertical}
                        />
                      </TabPanel>
                      <TabPanel active={activePage === "repositories"}>
                        <WelcomeScreen
                          titlebarHost={
                            activePage === "repositories" && layout.vertical
                              ? titlebarHost
                              : null
                          }
                        />
                      </TabPanel>
                    </>
                  ) : activePage === "mywork" ? (
                    <MyWorkScreen
                      active={true}
                      titlebarHost={layout.vertical ? titlebarHost : null}
                      verticalTabs={layout.vertical}
                    />
                  ) : activePage === "settings" ? (
                    <SettingsScreen
                      layoutPicker={{
                        mode: layout.mode,
                        onSelect: layout.selectMode,
                      }}
                    />
                  ) : activePage === "all-worktrees" ? (
                    <AllWorktreesPage
                      titlebarHost={layout.vertical ? titlebarHost : null}
                    />
                  ) : activePage === "help" ? (
                    <HelpScreen
                      titlebarHost={layout.vertical ? titlebarHost : null}
                    />
                  ) : (
                    <WelcomeScreen
                      titlebarHost={layout.vertical ? titlebarHost : null}
                    />
                  )}
                </div>
              </div>
              {layout.vertical && queueFlyoutHost && (
                <WorkQueuesFlyout
                  host={queueFlyoutHost}
                  status="open"
                  onSelect={(category) => {
                    useUiStore.getState().setWorkCategory(category);
                    useUiStore.getState().openMyWork();
                  }}
                />
              )}
              {docs && (
                <ShortcutsDialog
                  open={shortcutsOpen}
                  onOpenChange={setShortcutsOpen}
                />
              )}
            </div>
          </PreviewUpdateNotice>
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
