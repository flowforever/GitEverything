import { QueryClientProvider } from "@tanstack/react-query";
import type { Channel } from "@tauri-apps/api/core";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import { ConfirmDialogHost } from "@/components/confirm-dialog-host";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AgentSession, SessionTurn } from "@/features/sessions/store";
import type { ReviewEvent } from "@/lib/ai/agent";
import { queryClient } from "@/lib/query-client";
import { settingsKeys } from "@/lib/settings/queries";
import { commitTheme } from "@/lib/theme";
import { getTransport, installTransport } from "@/lib/transport";

async function mount() {
  const { repo, settings: baseSettings } = await import("./fixture-data");
  const baseTransport = getTransport();
  const root = document.documentElement;
  const query = new URLSearchParams(location.search);
  const scenario = query.get("scenario") ?? "mixed";
  if (!["mixed", "unknown"].includes(scenario)) throw Error("Unknown fixture");
  const settings = {
    ...baseSettings,
    theme:
      query.get("theme") === "dark" ? ("dark" as const) : ("light" as const),
    agentIsolation: "worktree" as const,
    defaultAgent: "codex" as const,
  };
  const trace: Record<string, unknown>[] = [];
  function entry(command: string, args?: Record<string, unknown>) {
    const { onEvent: _channel, ...safe } = args ?? {};
    trace.push({ command, ...safe });
    root.dataset.fixtureTrace = JSON.stringify(trace);
  }
  function reject(message: string): never {
    root.dataset.fixtureViolation = [root.dataset.fixtureViolation, message]
      .filter(Boolean)
      .join("; ");
    throw Error(message);
  }
  function expect(condition: unknown, message: string): asserts condition {
    if (!condition) reject(message);
  }
  const turn = (
    prompt: string,
    narration: string,
    costUsd: number | null,
  ): SessionTurn => ({
    prompt,
    narration,
    costUsd,
    status: "done",
    statusText: "",
    commitHash: null,
    error: null,
  });
  const session = (
    id: string,
    turns: SessionTurn[],
    nativeSessionId?: string,
  ): AgentSession => ({
    id,
    repoPath: repo,
    worktreePath: repo + "/fixture-agents/" + id,
    branch: "gd/session/" + id,
    base: "a".repeat(40),
    headHash: "a".repeat(40),
    claudeSessionId: "fixture-session-" + id,
    model: "fixture-model",
    effort: "medium",
    isolation: "worktree",
    agent: "codex",
    running: false,
    kept: false,
    turns,
    nativeSessionId,
  });
  const known = session(
    "known-cost",
    [
      turn("Known cost original", "First recorded cost", 0.1),
      turn("Unknown historical turn", "Unknown historical result", null),
      turn("Second cost turn", "Second recorded cost", 0.2),
    ],
    "native-fixture-known",
  );
  const unknown = session(
    "unknown-cost",
    [
      turn("Unknown cost original", "Cost was not reported", null),
      turn("Explicit zero turn", "Cost explicitly zero", 0),
    ],
    "native-fixture-unknown",
  );
  const second = session(
    "second-cost",
    [turn("Second billable history", "Historical second sample", 0.5)],
    "native-fixture-second",
  );
  const missing = session("missing-native", [
    turn("Missing original conversation", "No native session identity", null),
  ]);
  const dbPrefix = "ge-session-cost:" + scenario + ":";
  const seed =
    scenario === "mixed"
      ? [known, unknown, second, missing]
      : [unknown, missing];
  const backend: AgentSession[] =
    JSON.parse(sessionStorage.getItem(dbPrefix + "transcripts") ?? "null") ??
    structuredClone(seed);
  function persist() {
    sessionStorage.setItem(dbPrefix + "transcripts", JSON.stringify(backend));
  }
  const find = (id: unknown) => backend.find((s) => s.id === id);
  const stores = new Map<
    number,
    { name: string; data: Record<string, unknown> }
  >();
  function load(name: string): Record<string, unknown> {
    const raw = sessionStorage.getItem(dbPrefix + name);
    return raw ? JSON.parse(raw) : name === "settings.json" ? { settings } : {};
  }
  mockWindows("main");
  mockIPC(
    (command, raw) => {
      const args = (raw ?? {}) as Record<string, unknown>;
      if (command === "plugin:store|load") {
        const name = String(args.path);
        expect(/^[a-z0-9-]+\.json$/.test(name), "Unexpected fixture store");
        const existing = [...stores].find(([, s]) => s.name === name);
        if (existing) return existing[0];
        const rid = stores.size + 1;
        stores.set(rid, { name, data: load(name) });
        return rid;
      }
      if (command.startsWith("plugin:store|")) {
        const store = stores.get(Number(args.rid));
        if (!store) return reject("Unknown fixture store handle");
        const key = String(args.key);
        switch (command) {
          case "plugin:store|get":
            return [store.data[key] ?? null, Object.hasOwn(store.data, key)];
          case "plugin:store|has":
            return Object.hasOwn(store.data, key);
          case "plugin:store|entries":
            return Object.entries(store.data);
          case "plugin:store|set":
            store.data[key] = structuredClone(args.value);
            return;
          case "plugin:store|delete":
            return delete store.data[key];
          case "plugin:store|reload":
            store.data = load(store.name);
            return;
          case "plugin:store|save":
            sessionStorage.setItem(
              dbPrefix + store.name,
              JSON.stringify(store.data),
            );
            return;
        }
      }
      // Optional native probes (focus/capability) fail closed. No native command
      // executes in the host; only the synthetic transport below handles actions.
      throw Error("Unsupported mock IPC: " + command);
    },
    { shouldMockEvents: true },
  );
  const complete = new Set<string>();
  let active:
    | {
        channel: Channel<ReviewEvent>;
        resolve: (v: ReviewEvent | null) => void;
        prompt: string;
        index: number;
      }
    | undefined;
  const callbacks = (
    window as unknown as {
      __TAURI_INTERNALS__: { runCallback: (id: number, data: unknown) => void };
    }
  ).__TAURI_INTERNALS__;
  function dispatch(event: ReviewEvent) {
    if (!active) return reject("No pending synthetic session");
    callbacks.runCallback(active.channel.id, {
      index: active.index++,
      message: event,
    });
  }
  window.addEventListener("fixture-session-terminal", (event) => {
    if (!active) return reject("No pending synthetic session result");
    const mode = (event as CustomEvent<string>).detail;
    const ending = active;
    const result: ReviewEvent =
      mode === "failed"
        ? {
            kind: "error",
            message: "Synthetic provider unavailable",
            partialText: null,
            timedOut: false,
          }
        : {
            kind: "done",
            text: "Exact resumed response for " + ending.prompt,
            isError: false,
            costUsd: mode === "unknown" ? null : 0.025,
          };
    dispatch(result);
    dispatch(result); // Duplicate terminal + matching return must not count twice.
    callbacks.runCallback(ending.channel.id, {
      index: ending.index,
      end: true,
    });
    active = undefined;
    ending.resolve(result);
  });
  installTransport({
    async invoke<T>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> {
      if (command.includes("diagnostic")) return undefined as T;
      switch (command) {
        case "transcript_load_all":
          entry(command);
          return structuredClone(backend) as T;
        case "git_worktree_prune":
          expect(args?.repoPath === repo, "Wrong prune repo");
          entry(command, args);
          return undefined as T;
        case "git_worktree_list":
          expect(args?.repoPath === repo, "Wrong worktree list repo");
          return backend.map((s) => ({
            id: s.id,
            path: s.worktreePath,
            branch: s.branch,
            base: "",
          })) as T;
        case "agent_detect":
          return {
            found: true,
            authed: "authed",
            path: "/fixture/codex",
            version: "fixture",
          } as T;
        case "read_agent_commands":
          return [] as T;
        case "get_secret":
          return null as T;
        case "app_store_lock_acquire":
          return null as T;
        case "read_repo_instructions":
          return null as T;
        case "read_repo_ai_ignore":
          return [] as T;
        case "transcript_append_turn": {
          entry(command, args);
          const s = find(args?.id);
          expect(
            s &&
              args?.seq === s.turns.length &&
              typeof args.prompt === "string",
            "Wrong transcript turn identity/order",
          );
          s.turns.push({
            ...turn(String(args.prompt), "", null),
            status: "running",
          });
          persist();
          return undefined as T;
        }
        case "transcript_append_result": {
          entry(command, args);
          const s = find(args?.id);
          const seq = Number(args?.seq);
          const key = String(args?.id) + ":" + seq;
          expect(
            s && s.turns[seq]?.status === "running" && !complete.has(key),
            "Duplicate/wrong transcript result",
          );
          complete.add(key);
          s.turns[seq] = {
            ...s.turns[seq],
            status: args?.status as SessionTurn["status"],
            narration: String(args?.narration),
            costUsd: args?.costUsd as number | null,
            error: args?.error as string | null,
            commitHash: args?.commitHash as string | null,
            statusText: "",
          };
          persist();
          return undefined as T;
        }
        case "agent_session": {
          entry(command, args);
          expect(
            scenario === "mixed" &&
              !active &&
              args?.agent === "codex" &&
              args?.resume === true &&
              args.nativeSessionId === known.nativeSessionId &&
              args.sessionId === known.claudeSessionId &&
              args.worktreePath === known.worktreePath &&
              typeof args.userPrompt === "string" &&
              Boolean(args.onEvent),
            "Wrong session/checkout resume or unexpected new session",
          );
          return new Promise<ReviewEvent | null>((resolve) => {
            active = {
              channel: args.onEvent as Channel<ReviewEvent>,
              resolve,
              prompt: String(args.userPrompt),
              index: 0,
            };
            dispatch({
              kind: "status",
              text: "Synthetic exact resumed session",
            });
          }) as Promise<T>;
        }
        case "git_worktree_commit_all":
          entry(command, args);
          expect(
            args?.worktreePath === known.worktreePath &&
              typeof args.message === "string",
            "Wrong checkpoint target",
          );
          return null as T;
        default:
          // This fixture must never create/resume another worktree, post a forge
          // comment, invoke a real external tool, or change repository state.
          if (
            /^(transcript_|agent_session|agent_review|git_worktree_create|git_worktree_remove|git_worktree_delete|forge_pr_comment|forge_pr_review_submit|git_(push|commit|stage|reset|checkout|merge|rebase))/.test(
              command,
            )
          )
            return reject("Unexpected action: " + command);
          return baseTransport.invoke<T>(command, args);
      }
    },
  });
  queryClient.setDefaultOptions({ queries: { retry: false } });
  queryClient.setQueryData(settingsKeys.settings, settings);
  commitTheme(settings);
  root.dataset.appBrand = "giteverything";
  // Native transcript is loaded by the actual feature module on import, AFTER
  // installing the fixture transport. Use production RepositoryView's Tools
  // navigation rather than mounting a preselected session or mutating its store.
  const { RepositoryView } = await import(
    "@/features/repository/RepositoryView"
  );
  const { useUiStore } = await import("@/lib/stores/ui");
  await new Promise<void>((onApplied) =>
    useUiStore
      .getState()
      .openRepo(
        { root: repo, name: "orbit-ui" },
        { tab: "changes", onApplied },
      ),
  );
  createRoot(document.getElementById("root")!).render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <main className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
            <RepositoryView />
            <ConfirmDialogHost />
            <Toaster position="bottom-right" theme="light" />
          </main>
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>,
  );
  root.dataset.fixtureReady = "true";
}
void mount();
