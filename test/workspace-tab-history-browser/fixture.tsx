import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  VerticalWorkTitleBar,
  WorkDocumentBar,
} from "@/features/mywork/WorkDocumentBar";
import { useWorkTabLayout } from "@/features/mywork/work-tab-layout";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme } from "@/lib/theme";

const layoutMode = new URLSearchParams(location.search).get("layout");
const settings = { ...DEFAULT_SETTINGS, autoCheckUpdates: false };
queryClient.setQueryData(settingsKeys.settings, settings);
commitTheme(settings);
document.documentElement.dataset.appBrand = "giteverything";
localStorage.setItem(
  "giteverything.work-tab-layout",
  JSON.stringify({
    vertical: layoutMode !== "horizontal",
    railCollapsed: layoutMode === "compact",
    railWidth: 216,
    queuesCollapsed: false,
  }),
);
function Fixture() {
  const layout = useWorkTabLayout();
  const view = useUiStore((state) => state.view);
  return (
    <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
      {layout.vertical && (
        <VerticalWorkTitleBar
          native
          collapsed={layout.railCollapsed}
          title=""
          bindings={new Map()}
          onSwitchLayout={layout.cycleLayout}
          dockDragActive={false}
        />
      )}
      <div
        className={
          layout.vertical ? "gd-desktop-frame flex min-h-0 flex-1" : "contents"
        }
      >
        <WorkDocumentBar
          titleBar={!layout.vertical}
          vertical={layout.vertical}
          collapsed={layout.railCollapsed}
          railWidth={layout.railWidth}
          onResizeRail={layout.setRailWidth}
          onSwitchLayout={layout.cycleLayout}
        />
        <main
          className="gd-desktop-content flex min-w-0 flex-1 flex-col"
          data-fixture-view={view}
        >
          {view}
        </main>
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Fixture />
    </TooltipProvider>
  </QueryClientProvider>,
);
