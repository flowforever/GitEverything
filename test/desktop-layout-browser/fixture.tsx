import { QueryClientProvider } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ConfirmDialogHost } from "@/components/confirm-dialog-host";
import { useGlassRouteFade } from "@/components/glass-motion";
import { AppBackgroundShell } from "@/features/appearance/AppBackgroundShell";
import { useClipboardMergeRequest } from "@/features/mywork/useClipboardMergeRequest";
import { WatchMrDialog } from "@/features/mywork/WatchMrDialog";
import { TabPanel } from "@/features/repository/TabPanel";
import { useModalGateOpen } from "@/lib/hotkeys/modal-gate";
import { demoWatches, repos, rows } from "./fixture-data";
import "@/App.css";
// Match the app entry point: vendor Diff CSS follows App.css.
import "@git-diff-view/react/styles/diff-view.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ActivityDock } from "@/features/activity/ActivityDock";
import { HelpScreen } from "@/features/help/HelpScreen";
import { IssuesPanel } from "@/features/issues/IssuesPanel";
import { RemoteIssueView } from "@/features/issues/RemoteIssueView";
import { ConnectWorkRepoDialog } from "@/features/mywork/ConnectWorkRepoDialog";
import { MyWorkScreen, WorkQueuesFlyout } from "@/features/mywork/MyWorkScreen";
import {
  closeableWorkTab,
  useWorkspaceTabCloseActions,
  VerticalWorkTitleBar,
  WorkDocumentBar,
  type WorkQueueFlyoutHost,
} from "@/features/mywork/WorkDocumentBar";
import { useWorkTabLayout } from "@/features/mywork/work-tab-layout";
import { AllWorktreesPage } from "@/features/repository/AllWorktreesPage";
import { SettingsScreen } from "@/features/settings/SettingsScreen";
import {
  CommandPalette,
  useCommandPalette,
} from "@/features/shortcuts/CommandPalette";
import { ShortcutsDialog } from "@/features/shortcuts/ShortcutsDialog";
import { PreviewUpdateNotice } from "@/features/updates/PreviewUpdateNotice";
import { WelcomeScreen } from "@/features/welcome/WelcomeScreen";
import { migrateLegacyTheme } from "@/lib/extensions/appearance-theme-resources";
import { useHotkeyAction, useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { pushNotification } from "@/lib/stores/notifications";
import { useUiStore } from "@/lib/stores/ui";
import { workItemFromDocument } from "@/lib/stores/work-documents";
import { commitTheme, THEME_ORDER } from "@/lib/theme";

const params = new URLSearchParams(location.search);
const page = params.get("page") ?? "mywork";
const mode = params.get("layout") ?? "vertical";
const docs = params.has("docs");
const issueRoute = params.has("issue-route");
const navDemo = params.has("repo-nav-demo");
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
  ...(params.has("mentioned") && { myWorkTeamLabels: ["fixture-team"] }),
  theme:
    THEME_ORDER.find((t) => t === migrateLegacyTheme(params.get("palette"))) ??
    (params.get("dark") === "1" ? ("dark" as const) : ("light" as const)),
};
if (!(params.has("loading") && page === "repositories"))
  queryClient.setQueryData(settingsKeys.settings, settings);
queryClient.setQueryData(
  ["repo-owners", repos.map((repo) => repo.path).sort()],
  repos.map((repo) => ({
    ...repo,
    originPath: `${repo.owner}/${repo.repoName}`,
    originAuthority: repo.host,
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
store.openRepo({ root: startingRepo.path, name: startingRepo.name });
for (const item of navDemo || reviewDemo ? [] : rows.slice(0, 3)) {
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
    ...(params.has("compact-density")
      ? ([
          [9876, "Four digits with marker"],
          [43508, "Five digits"],
          [123456, "Six digits"],
        ] as const)
      : []),
  ] as const) {
    store.addBackgroundWorkDocument({
      host: "git.example.test",
      repoFullName: "demo/lantern-studio",
      number,
      title,
      repoPath: repos[0].path,
      repoName: repos[0].name,
      url: `https://git.example.test/demo/lantern-studio/-/merge_requests/${number}`,
    });
  }
}
if (page === "settings") store.openSettings(settingsPanel);
else if (page === "mywork") store.openMyWork();
else if (page === "help") store.openHelp();
else if (page === "all-worktrees") store.openAllWorktrees();
else store.openRepositories();
if (issueRoute) store.setWorkCategory("issues");

if (params.has("close-remote")) {
  const add = () =>
    store.addBackgroundWorkDocument({
      host: "git.example.test",
      repoFullName: "demo/uncloned",
      number: 901,
      title: "Unconnected review fixture",
      repoPath: "",
      repoName: "uncloned",
    });
  add();
  window.addEventListener("fixture-reopen-remote-mr", add);
}

function WorkCloseHarness() {
  const id = useUiStore(closeableWorkTab);
  const pending = useUiStore((state) => state.workDocumentConnection);
  const connectionItem = pending
    ? workItemFromDocument(pending.document)
    : null;
  const modal = useModalGateOpen();
  useHotkeysListener();
  useWorkspaceTabCloseActions(id, !modal);
  return (
    <>
      <ConfirmDialogHost />
      {pending && connectionItem && (
        <ConnectWorkRepoDialog
          item={connectionItem}
          closeWorkTabId={id}
          onClose={() => useUiStore.getState().clearWorkDocumentConnection()}
          onConnected={async () => {
            throw new Error("Unexpected fixture checkout");
          }}
        />
      )}
    </>
  );
}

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
  const globalSearchDemo = params.has("global-search");
  const globalPalette = useCommandPalette();
  useHotkeysListener();
  useHotkeyAction("command-palette", globalPalette.show, globalSearchDemo);
  const activePage =
    motion || globalSearchDemo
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
    <TooltipProvider>
      <PanelPortalBoundary>
        {params.has("watch") && <WatchClipboardHarness />}
        {params.has("close-remote") && <WorkCloseHarness />}
        {/* About borrows the actual app-wide updater context. Only enable
              its native synthetic no-update fixture for documentation. */}
        <PreviewUpdateNotice
          enabled={
            docs && activePage === "settings" && settingsPanel === "about"
          }
          forkStable
        >
          <AppBackgroundShell className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
            {layout.vertical && (
              <VerticalWorkTitleBar
                native={false}
                collapsed={layout.railCollapsed}
                title=""
                workspaceHeaderKey={
                  activePage === "mywork" ||
                  activePage === "repositories" ||
                  activePage === "help" ||
                  activePage === "settings" ||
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
                onPreviewRailResize={layout.previewRailResize}
                railResizeEpoch={layout.railResizeEpoch}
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
                ) : navDemo && liveView === "repo" && liveRepo ? (
                  <div data-fixture-actual-repo-landing={liveRepo}>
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
                    titlebarHost={layout.vertical ? titlebarHost : null}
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
            {globalSearchDemo && <CommandPalette {...globalPalette} />}
            {docs && (
              <ShortcutsDialog
                open={shortcutsOpen}
                onOpenChange={setShortcutsOpen}
              />
            )}
          </AppBackgroundShell>
        </PreviewUpdateNotice>
      </PanelPortalBoundary>
    </TooltipProvider>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <Fixture />
  </QueryClientProvider>,
);
