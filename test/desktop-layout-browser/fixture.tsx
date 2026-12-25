import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { repos, rows } from "./fixture-data";
import "@/App.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HelpScreen } from "@/features/help/HelpScreen";
import { MyWorkScreen } from "@/features/mywork/MyWorkScreen";
import {
  VerticalWorkTitleBar,
  WorkDocumentBar,
} from "@/features/mywork/WorkDocumentBar";
import { useWorkTabLayout } from "@/features/mywork/work-tab-layout";
import { SettingsScreen } from "@/features/settings/SettingsScreen";
import { WelcomeScreen } from "@/features/welcome/WelcomeScreen";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme } from "@/lib/theme";

const params = new URLSearchParams(location.search);
const page = params.get("page") ?? "mywork";
const mode = params.get("layout") ?? "vertical";
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  autoCheckUpdates: false,
  recentRepos: repos,
  seenGuideNudge: true,
  theme: params.get("dark") === "1" ? ("dark" as const) : ("light" as const),
};
queryClient.setQueryData(settingsKeys.settings, settings);
queryClient.setQueryData(
  ["repo-owners", repos.map((repo) => repo.path).sort()],
  repos,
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

const store = useUiStore.getState();
store.openRepo({ root: repos[0].path, name: repos[0].name });
for (const item of rows.slice(0, 3)) {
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
if (page === "settings") store.openSettings("appearance");
else if (page === "mywork") store.openMyWork();
else if (page === "help") store.openHelp();
else store.openRepositories();

function Fixture() {
  const layout = useWorkTabLayout();
  const [queueHost, setQueueHost] = useState<HTMLDivElement | null>(null);
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
            {layout.vertical && (
              <VerticalWorkTitleBar
                native={false}
                collapsed={layout.railCollapsed}
                title="GitEverything"
                bindings={new Map()}
                onSwitchLayout={layout.cycleLayout}
                dockDragActive={false}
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
                showWorkQueues={page === "mywork" && layout.vertical}
                onQueueHost={setQueueHost}
                queuesCollapsed={layout.queuesCollapsed}
                onToggleQueues={layout.toggleQueues}
              />
              <div className="gd-desktop-content flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
                {page === "mywork" ? (
                  <MyWorkScreen
                    active={true}
                    verticalTabs={layout.vertical}
                    queueHost={queueHost}
                    queuePicker={layout.railCollapsed || layout.queuesCollapsed}
                  />
                ) : page === "settings" ? (
                  <SettingsScreen
                    layoutPicker={{
                      mode: layout.mode,
                      onSelect: layout.selectMode,
                    }}
                  />
                ) : page === "help" ? (
                  <HelpScreen />
                ) : (
                  <WelcomeScreen />
                )}
              </div>
            </div>
          </div>
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
