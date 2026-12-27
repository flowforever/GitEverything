import { QueryClientProvider } from "@tanstack/react-query";
import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkDocumentBar } from "@/features/mywork/WorkDocumentBar";
import { SettingsScreen } from "@/features/settings/SettingsScreen";
import { PreviewUpdateNotice } from "@/features/updates/PreviewUpdateNotice";
import { applyLanguage } from "@/lib/i18n/runtime";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";

const params = new URLSearchParams(location.search);
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  uiLanguage: "en" as const,
  theme:
    params.get("theme") === "dark" ? ("dark" as const) : ("light" as const),
  analyticsEnabled: false,
  recordReplay: false,
  seenAnalyticsNotice: true,
};
queryClient.setQueryData(settingsKeys.settings, settings);
applyLanguage("en");
commitTheme(settings);

// Only the synthetic native/service boundary is replaced. Render the actual
// Settings rail, About panel, updater provider and workspace reminder. The
// production @tauri-apps/plugin-updater wrapper still constructs Update objects
// and closes their resources through the mocked Tauri IPC, just as in the app.
const calls: { command: string; args: unknown; at: number }[] = [];
function trace(command: string, args: unknown) {
  calls.push({ command, args, at: Date.now() });
  document.documentElement.dataset.fixtureCalls = JSON.stringify(calls);
}
function gate(name: string): Promise<void> {
  document.documentElement.dataset.fixtureGate = name;
  return new Promise<void>((resolve) => {
    window.addEventListener(
      "fixture-native-" + name,
      () => {
        document.documentElement.dataset.fixtureGate = "";
        resolve();
      },
      { once: true },
    );
  });
}
let checkCount = 0;
// Synthetic wall-clock boundary only. Real DOM, React, Tauri event listeners,
// production retry guards, and timer registration remain untouched.
let clock = Date.UTC(2026, 11, 5, 8);
Date.now = () => clock;
window.addEventListener("fixture-clock", (event) => {
  clock = (event as CustomEvent<number>).detail;
});
const registerTimer = window.setInterval.bind(window);
const clearTimer = window.clearInterval.bind(window);
const timers = new Set<number>();
window.setInterval = ((
  handler: TimerHandler,
  timeout?: number,
  ...args: unknown[]
) => {
  const id = registerTimer(handler, timeout, ...args);
  if (timeout === 60_000) {
    timers.add(id);
    trace("fixture-clock-poll-scheduled", { id, timeout });
  }
  return id;
}) as typeof window.setInterval;
window.clearInterval = ((id?: number) => {
  if (id !== undefined && timers.delete(id))
    trace("fixture-clock-poll-cleared", { id });
  clearTimer(id);
}) as typeof window.clearInterval;
window.addEventListener("fixture-native-focus", (event) => {
  const focused = (event as CustomEvent<boolean>).detail;
  void emit(focused ? "tauri://focus" : "tauri://blur").then(() =>
    trace("fixture-native-focus-delivered", focused),
  );
});

const candidate = (rid: number, version: string) => ({
  rid,
  currentVersion: "0.15.111",
  version,
  body: "Synthetic candidate metadata",
  rawJson: { version },
});
Object.defineProperty(globalThis, "isTauri", {
  value: true,
  configurable: true,
});
mockWindows("main");
mockIPC(
  async (command, args) => {
    trace(command, args);
    switch (command) {
      case "plugin:app|identifier":
        return params.has("wrong-identifier")
          ? "com.thebguy.gitdesktop"
          : "io.github.flowforever.gitdesktop";
      case "plugin:app|version":
        return "0.15.111";
      case "plugin:app|tauri_version":
        return "2.12.4";
      case "plugin:store|load":
        return 1;
      case "plugin:store|get":
        return [
          (args as { key?: string })?.key === "settings" ? settings : null,
          (args as { key?: string })?.key === "settings",
        ];
      case "plugin:window|current_monitor":
        return null;
      case "plugin:window|outer_position":
        return { x: 0, y: 0 };
      case "plugin:window|outer_size":
        return { width: innerWidth, height: innerHeight };
      case "record_diagnostic_event":
        return undefined;
      case "plugin:updater|check":
        checkCount++;
        switch (checkCount) {
          case 1:
          case 2:
            return null;
          case 3:
            await gate("wake-check");
            return candidate(101, "0.15.113");
          case 4:
            throw new Error("Synthetic offline update feed");
          case 5:
            await gate("reconnect-check");
            return candidate(102, "0.15.114");
          default:
            throw new Error("Unexpected additional updater check");
        }
      case "plugin:resources|close":
        return undefined;
      // There is deliberately no real installer, disk write, shell or quit.
      default:
        throw new Error("Unsupported synthetic native command " + command);
    }
  },
  { shouldMockEvents: true },
);
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    trace(command, args);
    if (command === "system_health")
      return {
        system: { os: "Linux", osVersion: "fixture", arch: "x86_64" },
        tools: [],
      } as T;
    throw new Error("Unsupported synthetic command " + command);
  },
});
document.documentElement.dataset.fixtureCalls = "[]";
useUiStore.getState().openSettings("general");
const root = createRoot(document.getElementById("root")!);
window.addEventListener("fixture-dispose", () => root.unmount(), {
  once: true,
});
root.render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <PreviewUpdateNotice forkStable>
        <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
          <WorkDocumentBar titleBar />
          <div className="gd-desktop-content flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
            <SettingsScreen />
          </div>
        </div>
      </PreviewUpdateNotice>
    </TooltipProvider>
  </QueryClientProvider>,
);
