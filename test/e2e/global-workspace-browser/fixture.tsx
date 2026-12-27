import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HelpScreen } from "@/features/help/HelpScreen";
import {
  useWorkTabNavigation,
  VerticalWorkTitleBar,
  WorkDocumentBar,
} from "@/features/mywork/WorkDocumentBar";
import { useWorkTabLayout } from "@/features/mywork/work-tab-layout";
import { SettingsScreen } from "@/features/settings/SettingsScreen";
import { CommandPalette } from "@/features/shortcuts/CommandPalette";
import { ShortcutsDialog } from "@/features/shortcuts/ShortcutsDialog";
import { WelcomeScreen } from "@/features/welcome/WelcomeScreen";
import {
  useEffectiveBindings,
  useHotkeyAction,
  useHotkeysListener,
} from "@/lib/hotkeys/hotkeys";
import { applyLanguage } from "@/lib/i18n/runtime";
import { queryClient } from "@/lib/query-client";
import { loadSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";
import { initZoom } from "@/lib/zoom/zoom";

const params = new URLSearchParams(location.search);
const key = "fixture-global-workspace-native-settings";
const initial = {
  ...structuredClone(DEFAULT_SETTINGS),
  theme:
    params.get("theme") === "dark" ? ("dark" as const) : ("light" as const),
  uiLanguage: "en" as const,
  analyticsEnabled: false,
  recordReplay: false,
  seenAnalyticsNotice: true,
  autoCheckUpdates: false,
  hideAi: true,
};
let staged = JSON.parse(sessionStorage.getItem(key) || JSON.stringify(initial));
const calls: { command: string; args: unknown }[] = [];
function trace(command: string, args: unknown) {
  calls.push({ command, args });
  document.documentElement.dataset.fixtureCalls = JSON.stringify(calls);
}
function reject(command: string): never {
  document.documentElement.dataset.fixtureUnexpected = JSON.stringify([
    ...JSON.parse(document.documentElement.dataset.fixtureUnexpected || "[]"),
    command,
  ]);
  throw new Error("Unsupported synthetic command: " + command);
}
Object.defineProperty(globalThis, "isTauri", {
  value: true,
  configurable: true,
});
mockWindows("main");
mockIPC(
  async (command, args) => {
    trace(command, args);
    const a = args as Record<string, unknown>;
    switch (command) {
      case "plugin:store|load":
        if (a.path === "last-checkout.json") return 2;
        if (a.path !== "settings.json") return reject(command + ":" + a.path);
        return 1;
      case "plugin:store|get":
        if (a.rid === 2) return [null, false];
        if (a.key !== "settings") return reject(command + ":" + a.key);
        return [staged, true];
      case "plugin:store|entries":
        if (a.rid === 2) return [];
        return [["settings", staged]];
      case "plugin:store|reload":
        if (a.rid === 2)
          throw new Error("No such file or directory (os error 2)");
        staged = JSON.parse(
          sessionStorage.getItem(key) || JSON.stringify(initial),
        );
        return;
      case "plugin:store|set":
        if (a.rid === 2) return reject(command + ":last-checkout-write");
        if (a.key !== "settings") return reject(command + ":" + a.key);
        staged = structuredClone(a.value);
        return;
      case "plugin:store|save":
        if (a.rid === 2) return reject(command + ":last-checkout-write");
        sessionStorage.setItem(key, JSON.stringify(staged));
        return;
      case "plugin:opener|open_url":
        // Actual Welcome action reaches only this synthetic native boundary.
        if (
          a.url !== "https://flowforever.github.io/GitEverything/" &&
          a.url !== "https://flowforever.github.io/GitEverything/en/"
        )
          return reject(command);
        return;
      case "plugin:app|identifier":
        return "io.github.flowforever.gitdesktop";
      case "plugin:app|version":
        return "0.15.111";
      case "plugin:app|tauri_version":
        return "2.12.4";
      case "plugin:webview|set_webview_zoom":
        return;
      case "plugin:window|current_monitor":
        return {
          name: "fixture-screen",
          position: { x: 0, y: 0 },
          size: { width: 1920, height: 1080 },
          scaleFactor: 1,
          workArea: {
            position: { x: 0, y: 0 },
            size: { width: 1920, height: 1040 },
          },
        };
      case "plugin:window|outer_position":
        return { x: 0, y: 0 };
      case "plugin:window|inner_position":
        return { x: 0, y: 0 };
      case "plugin:window|inner_size":
      case "plugin:window|outer_size":
        return { width: innerWidth, height: innerHeight };
      case "plugin:window|scale_factor":
        return 1;
      case "plugin:window|is_maximized":
      case "plugin:window|is_minimized":
      case "plugin:window|is_fullscreen":
        return false;
      case "plugin:window|set_min_size":
        return;
      case "app_store_lock_acquire":
        return "fixture-lock";
      case "app_store_lock_release":
      case "record_diagnostic_event":
        return;
      default:
        return reject(command);
    }
  },
  { shouldMockEvents: true },
);
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    trace(command, args);
    switch (command) {
      case "system_health":
        return {
          system: { os: "Linux", osVersion: "fixture", arch: "x86_64" },
          tools: [],
        } as T;
      case "app_store_lock_acquire":
        return "fixture-lock" as T;
      case "app_store_lock_release":
      case "record_diagnostic_event":
        return undefined as T;
      default:
        return reject(command);
    }
  },
});
const saved = await loadSettings();
queryClient.setQueryData(settingsKeys.settings, saved);
applyLanguage(saved.uiLanguage);
commitTheme(saved);
document.documentElement.dataset.appBrand = "giteverything";
initZoom();
useUiStore.getState().openSettings("appearance");

function Workspace() {
  const view = useUiStore((s) => s.view);
  const layout = useWorkTabLayout();
  const bindings = useEffectiveBindings();
  const [titlebarHost, setTitlebarHost] = useState<HTMLElement | null>(null);
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  useHotkeysListener();
  useWorkTabNavigation(!palette && !shortcuts);
  useHotkeyAction("open-settings", () => useUiStore.getState().openSettings());
  useHotkeyAction("show-help", () => useUiStore.getState().openHelp());
  useHotkeyAction("command-palette", () => setPalette(true));
  useHotkeyAction("show-shortcuts", () => setShortcuts(true));
  return (
    <TooltipProvider>
      <PanelPortalBoundary>
        <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
          {layout.vertical && (
            <VerticalWorkTitleBar
              native={false}
              collapsed={layout.railCollapsed}
              title=""
              workspaceHeaderKey={
                view === "help"
                  ? "help"
                  : view === "welcome"
                    ? "repositories"
                    : null
              }
              onWorkspaceHeaderHost={setTitlebarHost}
              bindings={bindings}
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
              titleBar={!layout.vertical}
              vertical={layout.vertical}
              collapsed={layout.railCollapsed}
              railWidth={layout.railWidth}
              onResizeRail={layout.setRailWidth}
              bindings={bindings}
              onSwitchLayout={layout.cycleLayout}
            />
            <div
              className={`gd-desktop-content flex min-h-0 min-w-0 flex-1 flex-col overflow-clip${layout.vertical ? " isolate" : ""}`}
            >
              {view === "settings" ? (
                <SettingsScreen
                  layoutPicker={{
                    mode: layout.mode,
                    onSelect: layout.selectMode,
                  }}
                />
              ) : view === "help" ? (
                <HelpScreen
                  titlebarHost={layout.vertical ? titlebarHost : null}
                />
              ) : view === "welcome" ? (
                <WelcomeScreen
                  titlebarHost={layout.vertical ? titlebarHost : null}
                />
              ) : (
                <div role="status">Fixture default workspace</div>
              )}
            </div>
          </div>
        </div>
        <CommandPalette open={palette} onOpenChange={setPalette} />
        <ShortcutsDialog open={shortcuts} onOpenChange={setShortcuts} />
      </PanelPortalBoundary>
    </TooltipProvider>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <Workspace />
  </QueryClientProvider>,
);
