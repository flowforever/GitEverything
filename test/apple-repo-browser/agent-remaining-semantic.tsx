import { QueryClientProvider } from "@tanstack/react-query";
import type { Channel } from "@tauri-apps/api/core";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AgentFileEvent } from "@/features/agent-progress/activity";
import { ChangesPanel } from "@/features/repository/ChangesPanel";
import { SessionConversation } from "@/features/sessions/SessionConversation";
import { type AgentSession, useSessionsStore } from "@/features/sessions/store";
import type { ReviewEvent } from "@/lib/ai/agent";
import { queryClient } from "@/lib/query-client";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { getTransport, installTransport } from "@/lib/transport";
import { settings as baseSettings, demoPaths } from "./fixture-data";

const root = "/fixture/agent-project";
const a = root + "/checkout-a";
const b = root + "/checkout-b";
const idA = "11111111-1111-4111-8111-111111111111";
const idA2 = "22222222-2222-4222-8222-222222222222";
const idB = "33333333-3333-4333-8333-333333333333";
const idA3 = "44444444-4444-4444-8444-444444444444";
const now = Date.now();
const settings = {
  ...baseSettings,
  hideAi: false,
  analyticsEnabled: false,
  agentIsolation: "worktree" as const,
};
const base = getTransport();
const calls: Record<string, unknown>[] = [];
let phase = 0;
let violation = "";
let held: (() => void) | undefined;
let finish: (() => void) | undefined;
let attempts = 0;
let historyPhase = 0;
function fail(message: string): never {
  violation = [violation, message].filter(Boolean).join("; ");
  throw Error(message);
}
function event(
  worktreePath: string,
  sessionId: string,
  toolUseId: string,
  paths: string[],
  status: AgentFileEvent["status"],
  offset: number,
  provider: AgentFileEvent["provider"] = "codex",
): AgentFileEvent {
  return {
    provider,
    sessionId,
    toolUseId,
    worktreePath,
    paths,
    status,
    timestamp: now + offset,
  };
}
const first = event(a, idA, "one", [demoPaths[0], demoPaths[0]], "pending", 1);
const second = event(a + "/", idA2, "two", [demoPaths[0]], "pending", 2);
const foreign = event(b, idB, "foreign", [demoPaths[1]], "pending", 3);
const invalid = event(
  a,
  "malformed?prompt=unsafe",
  "invalid",
  [],
  "uncertain",
  4,
);
const stale = event(a, idA, "stale", ["src/stale.ts"], "pending", 5);
const fresh = event(a, idA3, "fresh", [demoPaths[1]], "reported", 6);
const observed = event(
  a,
  "claude-fixture",
  "overlap",
  [demoPaths[1]],
  "reported",
  7,
  "claude",
);

const mkSession = (
  id: string,
  worktreePath: string,
  nativeSessionId: string,
  prompt: string,
): AgentSession => ({
  id,
  repoPath: root,
  worktreePath,
  branch: "same-branch",
  base: "a".repeat(40),
  headHash: "a".repeat(40),
  claudeSessionId: "app-" + id,
  model: "fixture-model",
  effort: "",
  isolation: "worktree",
  agent: "codex",
  nativeSessionId,
  running: false,
  kept: false,
  transcriptWritable: true,
  turns: [
    {
      prompt,
      narration: "Original " + prompt,
      status: "done",
      statusText: "",
      commitHash: null,
      costUsd: 0.125,
      error: null,
    },
  ],
});
const original = mkSession("original-a", a, idA, "Review original A");
const sibling = mkSession("sibling-b", b, idB, "Review sibling B");
const sessionMode = new URLSearchParams(location.search).has("session");
const readOnlyCommands = new Set([
  "git_status",
  "git_working_line_stats",
  "git_diff_file",
  "git_file_base64",
  "git_filter_ai_ignored",
  "git_ai_ignore_verdicts",
  "git_list_untracked",
  "git_list_tracked",
  "git_repo_identity",
  "git_branches",
  "forge_status",
  "git_remote_branches",
  "git_remotes",
  "read_repo_ai_ignore",
  "read_repo_syntax",
  "git_worktree_list_user",
  "git_unpushed_count",
]);
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (
      command === "record_diagnostic_event" ||
      command === "record_diagnostic"
    )
      return undefined as T;
    if (command === "agent_progress_settings")
      return { scopeRoots: [root], providers: [] } as T;
    if (command === "agent_progress_read") {
      if (args?.repoPath !== a && args?.repoPath !== b)
        return fail("Unexpected exact read checkout");
      const at = phase;
      calls.push({ command, repoPath: args.repoPath, phase: at });
      if (at === 1 && args.repoPath === a) {
        // A read already started before switching checkout; release it only
        // after the user has switched to the independent sibling view.
        await new Promise<void>((resolve) => {
          held = resolve;
        });
        calls.push({ command: "held-read-delivered", repoPath: a, phase: at });
        return { scopeEnabled: true, events: [stale] } as T;
      }
      if (at === 2) throw Error("Synthetic disconnected read");
      const events =
        at >= 3
          ? [fresh, observed, fresh, foreign]
          : [foreign, second, first, first, invalid];
      // Intentionally include sibling rows and duplicates as adversarial
      // response data. Production ChangesPanel owns checkout filtering.
      return { scopeEnabled: true, events: structuredClone(events) } as T;
    }
    if (command === "agent_progress_open_codex_session") {
      if (args?.repoPath === b && args.sessionId === idB) {
        calls.push({ command, repoPath: b, sessionId: idB });
        return undefined as T;
      }
      if (args?.repoPath === a && args.sessionId === idA3) {
        calls.push({ command, repoPath: a, sessionId: idA3 });
        return undefined as T;
      }
      return fail("Wrong original session or checkout requested");
    }
    // Startup history now loads in the store's reserved microtask after the
    // synthetic transport is installed. Model the exact two persisted rows
    // and their existing worktrees, not an empty/unknown success fallback.
    if (command === "transcript_load_all") {
      if (args !== undefined || historyPhase !== 0)
        return fail("Unexpected or repeated transcript startup load");
      historyPhase = 1;
      calls.push({ command });
      return structuredClone([original, sibling]) as T;
    }
    if (command === "git_worktree_prune" || command === "git_worktree_list") {
      if (
        args?.repoPath !== root ||
        Object.keys(args).length !== 1 ||
        historyPhase !== (command === "git_worktree_prune" ? 1 : 2)
      )
        return fail("Unexpected transcript startup worktree reconciliation");
      historyPhase++;
      calls.push({ command, repoPath: root });
      // The synthetic repo has no orphan admin entries to prune.
      if (command === "git_worktree_prune") return undefined as T;
      return [original, sibling].map((session) => ({
        id: session.id,
        path: session.worktreePath,
        branch: session.branch,
        base: session.base,
      })) as T;
    }
    if (
      command === "transcript_append_turn" ||
      command === "transcript_append_result"
    ) {
      if (
        !sessionMode ||
        args?.id !== original.id ||
        ![1, 2, 3].includes(Number(args.seq))
      )
        return fail("Unexpected transcript write");
      calls.push({ command, ...structuredClone(args) });
      return undefined as T;
    }
    if (command === "agent_session") {
      if (
        !sessionMode ||
        args?.worktreePath !== a ||
        args.sessionId !== original.claudeSessionId ||
        args.nativeSessionId !== idA ||
        args.resume !== true ||
        args.agent !== "codex" ||
        args.fork !== false
      )
        return fail(
          "Unexpected session request; refusing any new or foreign thread",
        );
      attempts++;
      calls.push({
        command,
        attempt: attempts,
        worktreePath: args.worktreePath,
        sessionId: args.sessionId,
        nativeSessionId: args.nativeSessionId,
        resume: args.resume,
        fork: args.fork,
        userPrompt: args.userPrompt,
      });
      if (attempts === 1) throw Error("Synthetic original session failure");
      const ticket = attempts;
      const channel = args.onEvent as Channel<ReviewEvent>;
      const terminal: ReviewEvent = {
        kind: "done",
        text: ticket === 2 ? "Recovered original A" : "Unknown cost result A",
        isError: false,
        costUsd: ticket === 2 ? 0.25 : null,
      };
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      channel.onmessage({ kind: "nativeSession", id: "unexpected-rebind" });
      channel.onmessage(terminal);
      // Duplicate terminal delivery and returned copy are intentional.
      channel.onmessage({ ...terminal, costUsd: 99 });
      return terminal as T;
    }
    if (command === "git_worktree_commit_all") {
      if (!sessionMode || args?.worktreePath !== a)
        return fail("Unexpected synthetic checkpoint target");
      calls.push({ command, ...structuredClone(args) });
      return null as T;
    }
    if (command === "git_stash_count") return 0 as T;
    if (command === "git_default_branch") return "master" as T;
    if (command === "get_secret") return null as T; // synthetic absence only; never read keychain
    if (command === "git_op_state")
      return {
        merging: false,
        rebasing: false,
        cherryPicking: false,
        reverting: false,
        editPaused: false,
        rebaseStop: null,
      } as T;
    if (command === "git_repo_identity") return root as T;
    if (readOnlyCommands.has(command)) return base.invoke<T>(command, args);
    return fail("Unexpected synthetic command " + command);
  },
});
queryClient.setQueryData(settingsKeys.settings, settings);
useUiStore.setState({
  repoPath: sessionMode ? root : a,
  repoName: "agent-project",
  repoTab: sessionMode ? "agent" : "changes",
});
useSessionsStore.setState({
  sessions: [original, sibling],
  activeId: original.id,
  hydrated: true,
  creating: false,
  busyId: null,
});
window.addEventListener("fixture-agent-phase", (evt) => {
  const next = (evt as CustomEvent<number>).detail;
  if (!Number.isInteger(next) || next !== phase + 1 || next > 3)
    fail("Non-sequential fixture backend phase");
  phase = next;
});
window.addEventListener("fixture-agent-release-read", () => {
  if (!held) fail("No held read to release");
  const fn = held;
  held = undefined;
  fn();
});
window.addEventListener("fixture-agent-release-turn", () => {
  if (!finish) fail("No held turn to release");
  const fn = finish;
  finish = undefined;
  fn();
});
Object.defineProperty(window, "geRemainingAgent", {
  value: () => ({
    calls: structuredClone(calls),
    phase,
    held: !!held,
    finish: !!finish,
    violation,
    sessionMode,
    historyPhase,
    historyLoading: useSessionsStore.getState().historyLoading,
    historyError: useSessionsStore.getState().historyError,
    hydrated: useSessionsStore.getState().hydrated,
    sessions: useSessionsStore
      .getState()
      .sessions.map(
        ({ id, nativeSessionId, worktreePath, running, turns }) => ({
          id,
          nativeSessionId,
          worktreePath,
          running,
          turns: structuredClone(turns),
        }),
      ),
  }),
});
function Checkouts() {
  const [checkout, setCheckout] = useState(a);
  return (
    <main className="flex h-dvh flex-col p-3">
      <div aria-label="Fixture checkout routing" className="flex gap-2">
        {[a, b].map((repoPath, i) => (
          <button
            key={repoPath}
            type="button"
            onClick={() => {
              useUiStore.setState({ repoPath, selectedFile: null });
              setCheckout(repoPath);
            }}
          >
            Fixture checkout {i === 0 ? "A" : "B"}
          </button>
        ))}
      </div>
      <section
        aria-label="Exact production Changes panel"
        className="min-h-0 w-[520px] flex-1 overflow-auto"
      >
        <ChangesPanel repoPath={checkout} active />
      </section>
    </main>
  );
}
function Sessions() {
  const session = useSessionsStore((state) =>
    state.sessions.find((x) => x.id === original.id),
  );
  if (!session) fail("Original session disappeared");
  return (
    <main className="flex h-dvh flex-col p-3">
      <section
        aria-label="Original session conversation"
        className="flex min-h-0 flex-1 flex-col"
      >
        <SessionConversation
          repoPath={root}
          session={session}
          terminalOpen={false}
        />
      </section>
    </main>
  );
}
const host = document.getElementById("root");
if (!host) throw Error("Missing fixture host");
createRoot(host).render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <PanelPortalBoundary>
        {sessionMode ? <Sessions /> : <Checkouts />}
        <Toaster />
      </PanelPortalBoundary>
    </TooltipProvider>
  </QueryClientProvider>,
);
