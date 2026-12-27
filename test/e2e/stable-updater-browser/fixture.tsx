import { QueryClientProvider } from "@tanstack/react-query";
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
const macHandoff = params.get("mac-handoff");
const theme = params.get("theme") === "dark" ? "dark" : "light";
const installedKey = "fixture-updater-success:" + theme;
const afterSuccess = params.has("after-success");
if (afterSuccess && sessionStorage.getItem(installedKey) !== "0.15.113")
  throw Error(
    "Fresh version boot requires successful synthetic updater receipt",
  );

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
let installCount = 0;
let handoffCount = 0;
const candidate = (rid: number) => ({
  rid,
  currentVersion: "0.15.111",
  version: "0.15.113",
  body: "Synthetic candidate metadata",
  rawJson: { version: "0.15.113" },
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
        return afterSuccess ? "0.15.113" : "0.15.111";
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
        if (afterSuccess) return null;
        if (macHandoff) {
          if (checkCount <= 2) return candidate(200 + checkCount);
          throw Error("Unexpected Mac fixture check");
        }
        switch (checkCount) {
          case 1:
            return candidate(101);
          case 2:
            await gate("no-update");
            return null;
          case 3:
            throw new Error("Synthetic private transport error");
          case 4:
            return candidate(102);
          case 5:
            return candidate(103);
          default:
            throw new Error("Unexpected additional updater check");
        }
      case "plugin:resources|close":
        return undefined;
      case "plugin:updater|download_and_install":
        installCount++;
        if (installCount === 1) {
          await gate("bad-signature");
          throw new Error("Synthetic native verifier refused signature");
        }
        if (installCount === 2) {
          await gate("download-failed");
          throw new Error("Synthetic native download failure");
        }
        if (installCount === 3 && !macHandoff && !afterSuccess) {
          await gate("install-success");
          sessionStorage.setItem(installedKey, "0.15.113");
          return;
        }
        throw new Error("Unexpected additional install");
      case "preview_open_signed_dmg":
        if (
          !macHandoff ||
          (args as { expectedVersion?: string }).expectedVersion !== "0.15.113"
        )
          throw Error("Wrong native DMG handoff");
        handoffCount++;
        if (handoffCount === 1) {
          await gate("mac-signature-refusal");
          throw Error("Synthetic private native DMG signature refusal");
        }
        if (handoffCount === 2) {
          await gate("mac-verified-handoff");
          return macHandoff === "quitting";
        }
        throw Error("Unexpected repeated Mac handoff");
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
createRoot(document.getElementById("root")!).render(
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
