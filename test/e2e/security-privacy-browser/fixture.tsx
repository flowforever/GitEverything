import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { Markdown } from "@/components/markdown/markdown";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SettingsScreen } from "@/features/settings/SettingsScreen";
import { applyLanguage } from "@/lib/i18n/runtime";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";

const params = new URLSearchParams(location.search);
// Test-only wall clock input. The production component still calculates the
// range from the unchanged actual form values and handles the actual button
// clicks. No React state or transport response is overwritten.
if (params.has("reject")) {
  const realNow = Date.now.bind(Date);
  let offset = 0;
  Date.now = () => realNow() + offset;
  Object.defineProperty(globalThis, "fixtureDiagnosticClock", {
    value: (days: number) => {
      if (![0, 31, -1].includes(days))
        throw new Error("Unexpected synthetic diagnostic clock offset");
      offset = days * 86400000;
      return offset;
    },
  });
}

const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  uiLanguage: "en" as const,
  theme:
    params.get("theme") === "dark" ? ("dark" as const) : ("light" as const),
  fetchLinkPreviews: false,
  autoCheckUpdates: false,
  analyticsEnabled: false,
  recordReplay: false,
  seenAnalyticsNotice: true,
};
queryClient.setQueryData(settingsKeys.settings, settings);
applyLanguage("en");
commitTheme(settings);

// Trace only the isolated fixture's synthetic provider/OS boundary. Neither
// this fixture nor its browser runner is allowed to read the real native app.
type Call = { command: string; args: unknown; at: number };
const calls: Call[] = [];
function trace(command: string, args: unknown) {
  calls.push({ command, args, at: Date.now() });
  document.documentElement.dataset.fixtureCalls = JSON.stringify(calls);
}
let generation = 0;
let saveAttempt = 0;
const report = [
  "GitEverything diagnostic report",
  "App version at export: 0.15.111",
  "Platform: synthetic renderer fixture",
  "2026-12-26T10:00:00.000Z  workspace.settings_started",
  "2026-12-26T10:00:01.000Z  file_tree.updated",
].join("\n");
const privateError = "synthetic-private-token-NA7/path/private-source.ts";

Object.defineProperty(globalThis, "isTauri", {
  value: true,
  configurable: true,
});
mockWindows("main");
mockIPC(
  async (command, args) => {
    trace(command, args);
    switch (command) {
      case "plugin:store|load":
        return 1;
      case "plugin:store|get":
        return [
          (args as { key?: string })?.key === "settings" ? settings : null,
          (args as { key?: string })?.key === "settings",
        ];
      case "plugin:app|identifier":
        return "io.github.flowforever.fixture";
      case "plugin:app|version":
        return "0.15.111";
      case "plugin:app|tauri_version":
        return "2.12.4";
      case "plugin:window|current_monitor":
        return null;
      case "plugin:window|outer_position":
        return { x: 0, y: 0 };
      case "plugin:window|outer_size":
        return { width: innerWidth, height: innerHeight };
      case "plugin:updater|check":
        return null;
      case "record_diagnostic_event":
        return undefined;
      case "create_diagnostic_report":
        generation++;
        if (params.has("reject") && generation === 1)
          throw new Error(privateError);
        return report;
      case "save_diagnostic_report":
        // First attempts cancel; the second one returns a synthetic success.
        // No real disk save; this traces exact outgoing report bytes only.
        saveAttempt++;
        return saveAttempt > 1;
      case "plugin:opener|open_url":
        return undefined;
      default:
        throw new Error("Unexpected isolated native command: " + command);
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
    // No link-preview request is allowed in this opted-out fixture.
    // The permitted repo read is still synthetic and tightly scoped.
    if (command === "forge_repo_url")
      return "https://synthetic.example.invalid/team/project" as T;
    throw new Error("Unexpected isolated transport command: " + command);
  },
});
document.documentElement.dataset.fixtureCalls = "[]";

// A real Markdown renderer as used by MR descriptions/comments, fed only
// synthetic hostile markup; no direct mutation of its sanitized DOM.
const hostile = `
## Synthetic untrusted merge request text

<a href="javascript:document.documentElement.dataset.fixtureExecuted='1'">Script URL</a>

<a href="ftp://untrusted.invalid/synthetic-token">Unsupported scheme</a>

<a href="//untrusted.invalid/synthetic-token">Authority link</a>

<a href="/&#9;/untrusted.invalid/synthetic-token">Encoded authority link</a>

<a data-ref="user" data-ref-user="../untrusted" href="ftp://untrusted.invalid/forged">Forged reference</a>

<form action="https://untrusted.invalid/form" method="post"><input name="secret" value="synthetic-token"><button>Submit untrusted form</button></form>

<script>document.documentElement.dataset.fixtureExecuted="1"</script>

<span onclick="document.documentElement.dataset.fixtureExecuted='1'">Inline event</span>

<map name="evil"><area href="https://untrusted.invalid/map" shape="rect" coords="0,0,10,10"></map>

<iframe src="https://untrusted.invalid/frame"></iframe>

[Explicit external link](https://allowed.invalid/documentation)
`;
useUiStore.getState().openSettings("general");
const root = document.getElementById("root")!;
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <div className="h-screen bg-background text-foreground">
        {params.has("markdown") ? (
          <main className="mx-auto max-w-3xl p-8">
            <Markdown
              refs={{
                provider: "github",
                repoPath: "/synthetic/review-checkout",
                lens: "origin",
              }}
            >
              {hostile}
            </Markdown>
          </main>
        ) : (
          <SettingsScreen />
        )}
      </div>
    </TooltipProvider>
  </QueryClientProvider>,
);
