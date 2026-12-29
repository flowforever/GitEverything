import { QueryClientProvider } from "@tanstack/react-query";
import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import "@/features/repository/repo-workbench.css";
import "@/features/welcome/repositories-workbench.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AgentActivityStrip } from "@/features/agent-progress/ActivityIndicators";
import {
  type AgentFileEvent, agentProgressSettingsKey, openCodexActivitySession,
  useWorktreeActivity,
} from "@/features/agent-progress/activity";
import { TrayPopoverWindow, type TraySnapshot } from "@/features/agent-progress/TrayPopover";
import { useTrayWorktreeNavigation } from "@/features/agent-progress/use-tray-worktree-navigation";
import { AllWorktreesPage } from "@/features/repository/AllWorktreesPage";
import { AgentIntegrationsSection } from "@/features/settings/AgentIntegrationsSection";
import { RecentWorktreesPanel } from "@/features/welcome/RecentWorktreesPanel";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useNotifications } from "@/lib/stores/notifications";
import { useUiStore } from "@/lib/stores/ui";
import { installTransport } from "@/lib/transport";
import type { UserWorktree } from "@/lib/git/worktree";

const mainA = "/fixture/agents/alpha", mainB = "/fixture/agents/beta";
const a = mainA + "/linked/shared", b = mainB + "/linked/shared";
const c = mainA + "/linked/recent", d = mainB + "/linked/history";
const original = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const decoy = "33333333-3333-4333-8333-333333333333";
const now = Date.UTC(2026, 11, 28, 12);
const hour = 3_600_000;
Date.now = () => now;
const mode = new URLSearchParams(location.search).get("mode") === "tray" ? "tray" : "hooks";
const calls: Record<string, unknown>[] = [];
const writes: Record<string, unknown>[] = [];
let violation = "";
const fail = (message: string): never => {
  violation += (violation ? "; " : "") + message;
  throw Error(message);
};
const settings = {
  ...DEFAULT_SETTINGS, hideAi: false, analyticsEnabled: false,
  autoCheckUpdates: false, uiLanguage: "en" as const,
  notifications: {
    ...DEFAULT_SETTINGS.notifications,
    sources: {
      ...DEFAULT_SETTINGS.notifications.sources,
      agents: { inApp: true, os: false },
    },
  },
  recentRepos: [
    { path: mainA, name: "Same repo", lastOpenedAt: new Date(now).toISOString() },
    { path: mainB, name: "Same repo", lastOpenedAt: new Date(now).toISOString() },
  ],
};
const codex = { provider: "codex" as const, configPath: "/fixture/.codex/hooks.json", installed: false, lastEventAt: null as number | null };
const claude = { provider: "claude" as const, configPath: "/fixture/.claude/settings.json", installed: false, lastEventAt: null as number | null };
let actual = false;
const row = (path: string, branch: string, timestamp: number, isMain = false): UserWorktree => ({
  path, branch, isMain, isLocked: false, isDetached: false, lockReason: "",
  head: "a".repeat(40), headCommitMs: timestamp, lastActivityMs: timestamp,
});
const worktrees = new Map([
  [mainA, [row(mainA, "main", now, true), row(a, "shared", now - 2 * hour), row(c, "recent", now - hour / 2)]],
  [mainB, [row(mainB, "main", now, true), row(b, "shared", now - 2 * hour), row(d, "history", now - 48 * hour)]],
]);
const event = (checkout: string, provider: "codex" | "claude", sessionId: string, status: AgentFileEvent["status"], paths: string[]): AgentFileEvent => ({
  provider, sessionId, toolUseId: provider + sessionId, worktreePath: checkout, paths, status, timestamp: now - 100,
});
function activity(path?: string): AgentFileEvent[] {
  const data = mode === "hooks"
    ? actual ? [event(a, "codex", decoy, "uncertain", []), event(a, "codex", original, "uncertain", []), event(a, "claude", "claude-original", "pending", ["src/actual.ts"]), event(b, "codex", other, "uncertain", [])] : []
    : [event(actual ? b : a, "codex", actual ? other : original, "pending", ["src/actual.ts"])];
  return path ? data.filter(x => x.worktreePath === path) : data;
}
const snapshot = (): TraySnapshot => ({
  generation: actual ? 3 : 2, days: 3, historyHours: 72, mine: [], team: [],
  worktrees: [
    { project: "Same repo", worktree: "shared", fileCount: 3, editing: actual, timestamp: now - 2 * hour }, // exact b, index 0
    { project: "Same repo", worktree: "recent", fileCount: 1, editing: false, timestamp: now - hour / 2 }, // c
    { project: "Same repo", worktree: "history", fileCount: 4, editing: false, timestamp: now - 48 * hour }, // d
    { project: "Same repo", worktree: "shared", fileCount: 2, editing: !actual, timestamp: now - 2 * hour }, // exact a, index 3
  ],
});
let releaseOld: (() => void) | undefined;
let trayReads = 0, oldReleased = false;
const memory = new Map<string, unknown>([["settings", settings],["overrides", {}],["items", []]]);
mockWindows("main");
mockIPC((command, args) => {
  const payload = args as { key?: string; value?: unknown; action?: string; index?: number; generation?: number };
  calls.push({ command, args: structuredClone(args) });
  if (command === "record_diagnostic_event" || command === "record_diagnostic") return undefined;
  if (command === "plugin:store|load") return 1;
  if (command === "plugin:store|get") return [memory.get(payload.key ?? "") ?? null, memory.has(payload.key ?? "")];
  if (command === "plugin:store|set" && ["items", "settings"].includes(payload.key ?? "")) {
    memory.set(payload.key!, structuredClone(payload.value)); return undefined;
  }
  if (command === "plugin:store|save" || command === "plugin:store|reload") return undefined;
  if (command === "tray_popover_snapshot" && mode === "tray") {
    ++trayReads;
    if (trayReads === 1) return new Promise<TraySnapshot>(resolve => {
      releaseOld = () => {
        oldReleased = true;
        resolve({ ...snapshot(), generation: 1, worktrees: [{ project: "STALE ONLY", worktree: "old", fileCount: 99, editing: true, timestamp: now - 1 }] });
      };
    });
    return snapshot();
  }
  if (command === "tray_popover_action" && mode === "tray") {
    if (payload.action === "refresh") return undefined;
    if (payload.action === "worktree" && payload.generation === snapshot().generation) {
      const target = [b,c,d,a][payload.index ?? -1];
      if (!target) return fail("Unknown tray row");
      void emit("tray-open-worktree", target);
      return undefined;
    }
    return fail("unexpected tray action " + JSON.stringify(payload));
  }
  return fail("Unexpected mock IPC " + command);
}, { shouldMockEvents: true });
// Only the real renderer's Tauri-gated listeners need this synthetic runtime
// presence flag. Every native invocation remains on the mock IPC boundary.
if (mode === "tray") Object.defineProperty(window, "isTauri", { value: true });
const tauri = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__;
const originalInvoke = tauri.invoke;
const subscriptions: string[] = [];
tauri.invoke = (command, args) => {
  if (command === "plugin:event|listen" && typeof args?.event === "string") subscriptions.push(args.event);
  return originalInvoke(command, args);
};
const allowedPaths = [mainA, mainB, a, b, c, d];
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    calls.push({ command, args: structuredClone(args) });
    switch (command) {
      case "agent_progress_settings":
        return { scopeRoots: [mainA, mainB], autoTrackRegistered: false, providers: [{ ...codex }, { ...claude }] } as T;
      case "agent_progress_configure": {
        if (mode !== "hooks") return fail("Hook action outside hooks fixture");
        const provider = args?.provider === "codex" ? codex : args?.provider === "claude" ? claude : null;
        if (!provider || !["preview","install"].includes(String(args?.action))) return fail("Invalid provider/action");
        if (args?.action === "install") {
          if (provider !== claude || claude.installed) return fail("Only exact Claude confirm is allowed");
          claude.installed = true;
          writes.push({ provider: "claude", action: "install" });
        }
        return { ...provider, changes: [provider === codex ? "Codex PostToolUse" : "Claude PostToolUse"] } as T;
      }
      case "agent_progress_read":
        if (args?.repoPath !== a && args?.repoPath !== b) return fail("Wrong activity checkout");
        return { scopeEnabled: true, events: activity(String(args.repoPath)) } as T;
      case "agent_progress_active": return activity() as T;
      case "agent_progress_open_codex_session":
        if (mode !== "hooks" || !actual || args?.repoPath !== a || args?.sessionId !== original) return fail("wrong exact session or checkout");
        return undefined as T;
      case "git_worktree_list_user": {
        const path = String(args?.repoPath);
        if (!allowedPaths.includes(path)) return fail("unknown worktree list");
        const list = worktrees.get(path.startsWith(mainA) ? mainA : mainB)!;
        return structuredClone(list) as T;
      }
      case "validate_repo":
        if (!allowedPaths.includes(String(args?.path))) return fail("unknown checkout open");
        return { root: args?.path, name: "Same repo" } as T;
      case "path_is_dir": return false as T;
      case "git_repo_identity":
        return (String(args?.repoPath).startsWith(mainA) ? mainA : mainB) as T;
      case "git_status":
        if (!allowedPaths.includes(String(args?.repoPath))) return fail("unowned status");
        return { branch: { name:"shared", detached:false, oid:"a".repeat(40), upstream:null, ahead:0, behind:0 }, entries:[] } as T;
      case "git_remotes":
      case "git_branches":
      case "git_remote_branches":
      case "git_stashes":
      case "git_submodules":
        return [] as T;
      case "git_op_state":
        if (!allowedPaths.includes(String(args?.repoPath))) return fail("unowned operation state");
        return { merging:false, rebasing:false, cherryPicking:false, reverting:false, editPaused:false, rebaseStop:null } as T;
      case "git_oplog_check":
        if (!allowedPaths.includes(String(args?.repoPath))) return fail("unowned oplog check");
        return [] as T;
      case "read_repo_branch_rules":
        if (!allowedPaths.includes(String(args?.repoPath))) return fail("unowned branch rules");
        return null as T;
      case "git_default_branch":
      case "git_remote_default_branch":
        return null as T;
      case "git_stash_count": return 0 as T;
      case "record_diagnostic":
      case "record_diagnostic_event":
        return undefined as T;
      default: return fail("Unexpected synthetic transport command " + command);
    }
  },
});
queryClient.setQueryData(settingsKeys.settings, settings);
useUiStore.setState({ repoPath: null, view: "welcome" });

function Activity({ checkout }: { checkout: string }) {
  const live = useWorktreeActivity(checkout, true);
  return <section aria-label={"Activity " + checkout}><AgentActivityStrip
    events={live.filter(x => x.worktreePath === checkout)} changed={new Set(["src/actual.ts"])}
    onOpenCodexSession={id => { void openCodexActivitySession(checkout,id); }}
  /></section>;
}
function Notifications() {
  useTrayWorktreeNavigation(true);
  return null;
}
function Inbox() {
  const notices = useNotifications();
  return <section aria-label="Actual notification store">{notices.filter(n=>n.kind==="agent-editing").map(n=><p key={n.id}>{n.repoPath} {n.title}</p>)}</section>;
}
Object.defineProperty(window, "geAgentHooksTray", {
  value: () => ({ calls: structuredClone(calls), writes: structuredClone(writes), violation,
    actual, installed: { codex: codex.installed, claude: claude.installed }, trayReads, oldReleased, subscriptions: [...subscriptions],
    repoPath: useUiStore.getState().repoPath, repoTab: useUiStore.getState().repoTab }),
});
Object.defineProperty(window, "geAgentSource", {
  value: async (action: string) => {
    if (action === "release-old" && mode === "tray") { if (!releaseOld) return fail("old snapshot not pending"); releaseOld(); }
    else if (action === "advance" && !actual) {
      if (mode === "hooks" && !claude.installed) return fail("cannot advance before confirmed hook");
      actual = true; claude.lastEventAt = now;
      await queryClient.invalidateQueries({queryKey: agentProgressSettingsKey});
      await queryClient.invalidateQueries({queryKey:["agent-progress","events"]});
      await queryClient.invalidateQueries({queryKey:["agent-progress","active"]});
      if (mode === "tray") window.dispatchEvent(new Event("focus"));
    } else if (action === "waves" && mode === "tray") {
      const row={path:a, project:"Same repo", worktree:"shared", wave:now};
      await emit("tray-worktree-edit-started",row);
      await emit("tray-worktree-edit-started",row);
      await emit("tray-worktree-edit-started",{...row,path:b});
    } else return fail("unexpected synthetic stimulus");
  },
});
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}><TooltipProvider>
    {mode === "hooks" ? <main className="grid grid-cols-2 gap-5 p-4">
      <section aria-label="Agent integrations fixture"><AgentIntegrationsSection /></section>
      <section><Activity checkout={a}/><Activity checkout={b}/></section>
    </main> : <main className="grid grid-cols-[360px_1fr] gap-4 p-3 h-dvh">
      <section aria-label="Actual Tray popover" className="overflow-auto"><TrayPopoverWindow/></section>
      <section aria-label="Repositories worktree surfaces" className="min-h-0 overflow-auto">
        <RecentWorktreesPanel/><AllWorktreesPage/><Inbox/><Notifications/><Notifications/>
      </section>
    </main>}
  </TooltipProvider></QueryClientProvider>
);
