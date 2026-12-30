import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AgentActivityStrip } from "@/features/agent-progress/ActivityIndicators";
import {
  type AgentFileEvent,
  useWorktreeActivity,
} from "@/features/agent-progress/activity";
import { useFollowLatest } from "@/features/agent-progress/use-follow-latest";
import { AgentIntegrationsSection } from "@/features/settings/AgentIntegrationsSection";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { installTransport } from "@/lib/transport";

const root = "/fixture/project";
const checkout = "/fixture/project-linked";
const file = "src/main.ts";
const settings = {
  ...DEFAULT_SETTINGS,
  hideAi: false,
  analyticsEnabled: false,
  recentRepos: [
    {
      path: root,
      name: "Fixture project",
      lastOpenedAt: "2026-12-28T00:00:00.000Z",
    },
  ],
};
let scope = true;
let resumedAt = 0;
const initialAt = Date.now();
const calls: Record<string, unknown>[] = [];
let violation = "";
function fail(message: string): never {
  violation = message;
  throw Error(message);
}
const event = (
  fresh: boolean,
  status: AgentFileEvent["status"],
): AgentFileEvent => ({
  provider: "codex",
  sessionId: "fixture-session",
  toolUseId: fresh ? "after-resume" : "before-pause",
  worktreePath: checkout,
  paths: [file],
  status,
  timestamp: fresh ? resumedAt : initialAt,
});
mockWindows("main");
mockIPC(
  (command, args) => {
    if (command === "plugin:store|load") return 1;
    if (
      command === "plugin:store|get" &&
      (args as { key?: string })?.key === "settings"
    )
      return [settings, true];
    fail("Unexpected synthetic plugin call " + command);
  },
  { shouldMockEvents: true },
);
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    switch (command) {
      case "agent_progress_settings":
        calls.push({ command, scope });
        return {
          scopeRoots: scope ? [root] : [],
          autoTrackRegistered: false,
          providers: [
            {
              provider: "codex",
              configPath: "/fixture/codex/hooks.json",
              installed: true,
              lastEventAt: initialAt,
            },
          ],
        } as T;
      case "agent_progress_set_scope":
        if (
          args?.repoPath !== root ||
          typeof args.enabled !== "boolean" ||
          args.enabled === scope
        )
          return fail("Unexpected exact observation scope request");
        scope = args.enabled;
        if (scope) resumedAt = Date.now();
        calls.push({ command, args: { repoPath: root, enabled: scope } });
        return undefined as T;
      case "agent_progress_read": {
        if (args?.repoPath !== checkout)
          return fail("Unexpected activity checkout");
        const fresh = Boolean(resumedAt);
        const status =
          fresh && Date.now() - resumedAt >= 5000 ? "reported" : "pending";
        const events = scope ? [event(fresh, status)] : [];
        // The event source is synthetic and independent of Follow latest.
        // Scope changes only which exact checkout events are returned.
        calls.push({
          command,
          repoPath: checkout,
          scope,
          events: structuredClone(events),
        });
        return { scopeEnabled: scope, events } as T;
      }
      default:
        if (command === "record_diagnostic_event") return undefined as T;
        return fail("Unexpected synthetic command " + command);
    }
  },
});
queryClient.setQueryData(settingsKeys.settings, settings);
const changed = new Set<string>(); // No confirmed Git change; never invent a navigation.
function ScopeFixture() {
  const events = useWorktreeActivity(checkout, true);
  const follow = useFollowLatest({
    repoPath: checkout,
    active: true,
    events,
    changed,
    confirmedAt: 0,
    blocked: false,
    openDiff: () => fail("Unexpected Follow open without confirmed Git"),
  });
  return (
    <main className="max-w-4xl p-4">
      <section aria-label="Exact worktree activity">
        <AgentActivityStrip
          events={events}
          changed={changed}
          following={follow.following}
          highlight={follow.highlight}
          onFollowChange={follow.setFollowing}
        />
      </section>
      <AgentIntegrationsSection />
    </main>
  );
}
Object.defineProperty(window, "geObservationScope", {
  value: () => ({ scope, resumedAt, calls: structuredClone(calls), violation }),
});
const host = document.getElementById("root");
if (!host) throw Error("Missing synthetic host");
createRoot(host).render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <ScopeFixture />
    </TooltipProvider>
  </QueryClientProvider>,
);
