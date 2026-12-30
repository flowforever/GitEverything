import { fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SessionHistoryNotice } from "@/features/sessions/SessionHistoryNotice";
import {
  type AgentSession,
  type SessionTurn,
  useSessionsStore,
} from "@/features/sessions/store";
import { type ReviewEvent } from "@/lib/ai/agent";
import { estimateRunCost, sessionCost } from "@/lib/ai/cost";

const bridge = vi.hoisted(() =>
  vi.fn(
    async (command: string, _args?: unknown): Promise<unknown> =>
      command === "transcript_load_all" ? [] : null,
  ),
);
const worktree = vi.hoisted(() => ({
  commit: vi.fn(async () => null),
  create: vi.fn(),
  prune: vi.fn(async () => undefined),
  list: vi.fn(async () => []),
}));
const emit = vi.hoisted(() => vi.fn());
const identity = vi.hoisted(() => vi.fn(async (repo: string) => repo));
const preview = vi.hoisted(() => ({ enabled: false }));
vi.mock("@/lib/app-display-name", async (original) => ({
  ...(await original<typeof import("@/lib/app-display-name")>()),
  get isRefactorPreview() {
    return preview.enabled;
  },
}));
vi.mock("@/lib/git/repo-identity", async (original) => ({
  ...(await original<typeof import("@/lib/git/repo-identity")>()),
  repoIdentity: identity,
}));
vi.mock("@/lib/tauri/invoke", async (original) => ({
  ...(await original<typeof import("@/lib/tauri/invoke")>()),
  invoke: bridge,
}));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  Channel: class {
    onmessage: ((event: ReviewEvent) => void) | undefined;
  },
}));
vi.mock("@/lib/git/worktree", async (original) => ({
  ...(await original<typeof import("@/lib/git/worktree")>()),
  commitWorktreeAll: worktree.commit,
  createWorktree: worktree.create,
  pruneWorktrees: worktree.prune,
  listWorktrees: worktree.list,
}));
vi.mock("@/lib/notifications/emit", () => ({ emitNotification: emit }));
vi.mock("@/features/sessions/watching", () => ({
  isWatchingAgentSurface: () => false,
}));
const settled: SessionTurn = {
  prompt: "Initial approved turn",
  narration: "Initial reply",
  status: "done",
  statusText: "",
  commitHash: null,
  costUsd: 0.125,
  error: null,
};
const session = (
  id: string,
  agent: "codex" | "claude",
  nativeSessionId?: string,
): AgentSession => ({
  id,
  repoPath: "/repo",
  worktreePath: "/repo/" + id,
  branch: "same-branch",
  base: "a".repeat(40),
  headHash: "a".repeat(40),
  claudeSessionId: "app-" + id,
  model: "fixture",
  effort: "",
  isolation: "worktree",
  agent,
  nativeSessionId,
  running: false,
  kept: false,
  turns: [{ ...settled }],
});
type Call = {
  onEvent: { onmessage: (e: ReviewEvent) => void };
  sessionId: string;
  nativeSessionId: string | null;
  worktreePath: string;
  userPrompt: string;
  resume: boolean;
  agent: string;
};
const current = (id: string) =>
  useSessionsStore.getState().sessions.find((x) => x.id === id)!;
const done = (costUsd: number | null): ReviewEvent => ({
  kind: "done",
  text: "Actual fixture result",
  isError: false,
  costUsd,
});
beforeEach(async () => {
  preview.enabled = false;
  await useSessionsStore.getState().hydrate();
  bridge
    .mockReset()
    .mockImplementation(async (command: string) =>
      command === "transcript_load_all" ? [] : null,
    );
  worktree.commit.mockClear();
  worktree.create.mockClear();
  worktree.list.mockClear();
  worktree.prune.mockClear();
  emit.mockClear();
  identity.mockReset().mockImplementation(async (repo) => repo);
  useSessionsStore.setState({
    sessions: [
      session("one", "codex", "native-original"),
      session("two", "claude"),
    ],
    activeId: "two",
    hydrated: true,
    historyError: null,
    historyLoading: false,
    creating: false,
    busyId: null,
  });
});
describe("Agent session history recovery", () => {
  const begin = () =>
    useSessionsStore
      .getState()
      .start(
        "/repo",
        "private retained task",
        "fixture",
        "codex",
        "low",
        undefined,
        undefined,
        "worktree",
      );
  it("shares pending history load, blocks new Worktrees and Send on malformed legacy, preserves existing state and requires explicit Retry", async () => {
    useSessionsStore.setState({ hydrated: false });
    let refuse!: (error: unknown) => void;
    let calls = 0;
    bridge.mockImplementation(async (command) => {
      if (command === "transcript_load_all") {
        calls++;
        return new Promise((_resolve, reject) => {
          refuse = reject;
        });
      }
      return null;
    });
    const original = useSessionsStore.getState().sessions;
    const first = useSessionsStore.getState().hydrate();
    const second = begin();
    await vi.waitFor(() => expect(calls).toBe(1));
    expect(worktree.create).not.toHaveBeenCalled();
    refuse({ kind: "legacySessionHistoryDamaged" });
    await first;
    expect(await second).toBeNull();
    expect(useSessionsStore.getState().sessions).toBe(original);
    expect(useSessionsStore.getState().hydrated).toBe(false);
    expect(worktree.prune).not.toHaveBeenCalled();
    await useSessionsStore.getState().hydrate();
    await useSessionsStore.getState().send("one", "not sent");
    expect(await begin()).toBeNull();
    expect(calls).toBe(1);
    expect(bridge.mock.calls.map(([command]) => command)).toEqual([
      "transcript_load_all",
    ]);
    expect(worktree.create).not.toHaveBeenCalled();

    bridge.mockImplementation(async (command) => {
      if (command === "transcript_load_all") {
        calls++;
        return [];
      }
      return null;
    });
    const view = render(createElement(SessionHistoryNotice));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Legacy Agent session history is damaged",
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry load" }));
    await vi.waitFor(() =>
      expect(useSessionsStore.getState().hydrated).toBe(true),
    );
    expect(calls).toBe(2);
    expect(useSessionsStore.getState().historyError).toBeNull();
    expect(useSessionsStore.getState().sessions.map((s) => s.id)).toEqual([
      "two",
    ]);
    expect(current("two").transcriptWritable).toBe(false);
    expect(current("two").historyDetached).toBe(true);
    expect(useSessionsStore.getState().activeId).toBe("two");
    await useSessionsStore.getState().send("two", "stale reply");
    expect(bridge.mock.calls.map(([command]) => command)).toEqual([
      "transcript_load_all",
      "transcript_load_all",
    ]);
    view.unmount();
  });
  it("a typed native refusal arriving after hydration blocks the next start without retry or deleting the retained Worktree", async () => {
    worktree.create.mockResolvedValueOnce({
      id: "blocked-new",
      path: "/repo/blocked-new",
      branch: "gd/session/blocked-new",
      base: "a".repeat(40),
    });
    bridge.mockImplementation(async (command) => {
      if (command === "transcript_create") {
        throw Object.assign(new Error("Legacy history damaged"), {
          kind: "legacySessionHistoryDamaged",
        });
      }
      return null;
    });
    expect(await begin()).toBeNull();
    expect(useSessionsStore.getState().historyError).toContain(
      "Legacy Agent session history is damaged",
    );
    expect(await begin()).toBeNull();
    expect(worktree.create).toHaveBeenCalledTimes(1);
    expect(bridge.mock.calls.map(([command]) => command)).toEqual([
      "transcript_create",
    ]);
  });
  it("explicit recovery replaces stale idle history with native stricter identity and retains pending or selected missing rows as non-sendable", async () => {
    useSessionsStore.setState({
      hydrated: false,
      historyError: "Prior failure",
      sessions: [
        session("one", "codex", "native-old"),
        session("two", "claude"),
        { ...session("running-missing", "codex"), running: true },
      ],
    });
    bridge.mockImplementation(async (command) =>
      command === "transcript_load_all"
        ? [
            {
              ...session("one", "codex", "native-fixed"),
              transcriptWritable: false,
            },
          ]
        : null,
    );
    await useSessionsStore.getState().retryHistory();
    expect(current("one").nativeSessionId).toBe("native-fixed");
    expect(current("one").transcriptWritable).toBe(false);
    expect(current("two").historyDetached).toBe(true);
    expect(current("two").transcriptWritable).toBe(false);
    expect(current("running-missing").running).toBe(true);
    expect(current("running-missing").transcriptWritable).toBe(false);
    await useSessionsStore.getState().send("one", "unsafe");
    await useSessionsStore.getState().send("two", "unsafe");
    await useSessionsStore.getState().discard("two");
    expect(
      bridge.mock.calls.some(
        ([cmd]) =>
          cmd === "transcript_append_turn" ||
          cmd === "transcript_remove" ||
          cmd === "agent_session",
      ),
    ).toBe(false);
    expect(worktree.prune).not.toHaveBeenCalled();
  });
  it("distinguishes unreadable existing history and retains an ambiguous read-only record even if Worktree is absent", async () => {
    useSessionsStore.setState({ hydrated: false });
    bridge.mockImplementation(async (command) => {
      if (command === "transcript_load_all")
        throw { kind: "sessionHistoryUnreadable" };
      return null;
    });
    await useSessionsStore.getState().hydrate();
    expect(useSessionsStore.getState().historyError).toContain(
      "could not be safely read",
    );
    expect(bridge.mock.calls.map(([command]) => command)).toEqual([
      "transcript_load_all",
    ]);

    bridge.mockImplementation(async (command) =>
      command === "transcript_load_all"
        ? [
            {
              ...session("read-only-history", "codex"),
              transcriptWritable: false,
            },
          ]
        : null,
    );
    await useSessionsStore.getState().retryHistory();
    expect(current("read-only-history").transcriptWritable).toBe(false);
    expect(
      bridge.mock.calls.some(([command]) => command === "transcript_remove"),
    ).toBe(false);
  });
});
describe("Agent session worktree hydration policy", () => {
  it.each([false, true])(
    "normal hydration uses read-only list and prunes only outside Preview (%s)",
    async (isPreview) => {
      preview.enabled = isPreview;
      useSessionsStore.setState({ hydrated: false, historyError: null });
      bridge.mockImplementation(async (command) =>
        command === "transcript_load_all"
          ? [session("hydrated", "codex")]
          : null,
      );
      await useSessionsStore.getState().hydrate();
      expect(worktree.prune).toHaveBeenCalledTimes(isPreview ? 0 : 1);
      expect(worktree.list).toHaveBeenCalledWith("/repo");
      expect(useSessionsStore.getState().hydrated).toBe(true);
    },
  );
});
describe("new Agent transcript initialization", () => {
  const start = () =>
    useSessionsStore
      .getState()
      .start(
        "/repo",
        "Exact new prompt",
        "fixture",
        "codex",
        "low",
        undefined,
        undefined,
        "worktree",
      );
  const configure = () => {
    worktree.create.mockResolvedValueOnce({
      id: "new",
      path: "/repo/new",
      branch: "gd/session/new",
      base: "a".repeat(40),
    });
  };
  it("waits for native acknowledgement of header and then first prompt, even if other IPC would win", async () => {
    configure();
    let header!: () => void;
    let initial!: () => void;
    const commands: string[] = [];
    bridge.mockImplementation(async (command) => {
      commands.push(command);
      if (command === "transcript_create")
        return new Promise<void>((resolve) => {
          header = resolve;
        });
      if (command === "transcript_append_turn")
        return new Promise<void>((resolve) => {
          initial = resolve;
        });
      if (command === "agent_session")
        return new Promise(() => {
          /* keep this synthetic turn pending */
        });
      return null;
    });
    const pending = start();
    await vi.waitFor(() => expect(commands).toEqual(["transcript_create"]));
    expect(useSessionsStore.getState().creating).toBe(true);
    expect(useSessionsStore.getState().sessions.map((s) => s.id)).toEqual([
      "one",
      "two",
    ]);
    expect(await start()).toBeNull();
    expect(worktree.create).toHaveBeenCalledTimes(1);
    header();
    await vi.waitFor(() =>
      expect(commands).toEqual(["transcript_create", "transcript_append_turn"]),
    );
    expect(useSessionsStore.getState().creating).toBe(true);
    expect(useSessionsStore.getState().sessions.map((s) => s.id)).toEqual([
      "one",
      "two",
    ]);
    let competing: Promise<void> | undefined;
    const unsubscribe = useSessionsStore.subscribe((state) => {
      if (state.sessions.some((s) => s.id === "new") && !competing) {
        expect(state.sessions.find((s) => s.id === "new")?.running).toBe(true);
        competing = state.send("new", "Unexpected concurrent prompt");
      }
    });
    initial();
    expect(await pending).toBe("new");
    await competing;
    unsubscribe();
    expect(commands).toEqual([
      "transcript_create",
      "transcript_append_turn",
      "agent_session",
    ]);
    expect(current("new").turns.map((t) => t.prompt)).toEqual([
      "Exact new prompt",
    ]);
  });
  it("does not publish or delete a header-only snapshot while hydration overlaps initial append", async () => {
    configure();
    let initial!: () => void;
    const commands: string[] = [];
    bridge.mockImplementation(async (command) => {
      commands.push(command);
      if (command === "transcript_append_turn") {
        return new Promise<void>((resolve) => {
          initial = resolve;
        });
      }
      if (command === "transcript_load_all")
        return [{ ...session("new", "codex"), turns: [] }];
      if (command === "agent_session")
        return new Promise(() => {
          /* hold synthetic turn */
        });
      return null;
    });
    const pending = start();
    await vi.waitFor(() =>
      expect(commands).toEqual(["transcript_create", "transcript_append_turn"]),
    );
    useSessionsStore.setState({ hydrated: false });
    await useSessionsStore.getState().hydrate();
    expect(commands).toEqual([
      "transcript_create",
      "transcript_append_turn",
      "transcript_load_all",
    ]);
    expect(useSessionsStore.getState().sessions.map((s) => s.id)).toEqual([
      "one",
      "two",
    ]);
    expect(worktree.list).not.toHaveBeenCalledWith("/repo");
    initial();
    expect(await pending).toBe("new");
    expect(commands.at(-1)).toBe("agent_session");
    expect(current("new").turns).toHaveLength(1);
  });
  it.each(["transcript_create", "transcript_append_turn"])(
    "does not launch, retry or delete on uncertain %s failure",
    async (failed) => {
      configure();
      const commands: string[] = [];
      bridge.mockImplementation(async (command) => {
        commands.push(command);
        if (command === failed)
          throw new Error("simulated storage acknowledgement failure");
        return null;
      });
      expect(await start()).toBeNull();
      expect(commands).toEqual(
        failed === "transcript_create"
          ? ["transcript_create"]
          : ["transcript_create", "transcript_append_turn"],
      );
      expect(useSessionsStore.getState().creating).toBe(false);
      expect(useSessionsStore.getState().sessions.map((s) => s.id)).toEqual([
        "one",
        "two",
      ]);
      expect(useSessionsStore.getState().activeId).toBe("two");
    },
  );
});

describe("continued Agent turn reservation", () => {
  it("keeps terminal ACK reserved and rejects another Send from a sync subscriber or while the write is pending", async () => {
    useSessionsStore.setState({
      sessions: [session("pending-terminal", "codex", "original")],
    });
    let rejectResult!: (error: Error) => void;
    const commands: string[] = [];
    bridge.mockImplementation(async (command, args) => {
      commands.push(command);
      if (command === "agent_session") {
        const terminal = done(null);
        (args as Call).onEvent.onmessage(terminal);
        return terminal;
      }
      if (command === "transcript_append_result")
        return new Promise<void>((_, reject) => {
          rejectResult = reject;
        });
      return null;
    });
    let attempted: Promise<void> | undefined;
    const unsubscribe = useSessionsStore.subscribe((state) => {
      if (!attempted && state.sessions[0]?.turns[1]?.status === "done") {
        attempted = state.send(
          "pending-terminal",
          "Synchronous competing prompt",
        );
      }
    });
    const first = useSessionsStore
      .getState()
      .send("pending-terminal", "Exact prompt");
    await vi.waitFor(() =>
      expect(commands).toContain("transcript_append_result"),
    );
    expect(current("pending-terminal").running).toBe(true);
    await attempted;
    await useSessionsStore
      .getState()
      .send("pending-terminal", "While result ACK pending");
    expect(commands.filter((c) => c === "agent_session")).toHaveLength(1);
    rejectResult(new Error("late refusal"));
    await first;
    unsubscribe();
    expect(current("pending-terminal").running).toBe(false);
    expect(current("pending-terminal").turns[1]).toMatchObject({
      narration: "Actual fixture result",
      status: "done",
    });
    await useSessionsStore
      .getState()
      .send("pending-terminal", "After uncertain result");
    expect(commands.filter((c) => c === "agent_session")).toHaveLength(1);
  });
  it("cannot send a sparse or duplicate legacy transcript marked non-sendable", async () => {
    useSessionsStore.setState({
      sessions: [
        {
          ...session("historical-gap", "codex", "original"),
          transcriptWritable: false,
        },
      ],
    });
    const acknowledged = vi.fn();
    await useSessionsStore
      .getState()
      .send("historical-gap", "Do not reuse sequence", acknowledged);
    expect(bridge).not.toHaveBeenCalled();
    expect(acknowledged).not.toHaveBeenCalled();
    expect(current("historical-gap").turns).toHaveLength(1);
  });

  it("does not start or continue after an unacknowledged continued-turn prompt", async () => {
    useSessionsStore.setState({
      sessions: [session("failed-prompt", "codex", "original")],
    });
    const commands: string[] = [];
    bridge.mockImplementation(async (command) => {
      commands.push(command);
      if (command === "transcript_append_turn")
        throw Error("simulated storage refusal");
      return null;
    });
    await useSessionsStore
      .getState()
      .send("failed-prompt", "Retain this exact prompt");
    expect(current("failed-prompt").turns[1]).toMatchObject({
      prompt: "Retain this exact prompt",
      status: "error",
    });
    await useSessionsStore
      .getState()
      .send("failed-prompt", "Do not launch another");
    expect(commands).toEqual(["transcript_append_turn"]);
  });

  it("retains the memory result and blocks a later send after terminal persistence fails", async () => {
    useSessionsStore.setState({
      sessions: [session("failed-result", "codex", "original")],
    });
    const commands: string[] = [];
    bridge.mockImplementation(async (command, args) => {
      commands.push(command);
      if (command === "agent_session") {
        const terminal = done(null);
        (args as Call).onEvent.onmessage(terminal);
        return terminal;
      }
      if (command === "transcript_append_result")
        throw Error("simulated terminal storage refusal");
      return null;
    });
    await useSessionsStore
      .getState()
      .send("failed-result", "First continued prompt");
    await vi.waitFor(() =>
      expect(commands).toContain("transcript_append_result"),
    );
    await Promise.resolve();
    expect(current("failed-result").turns[1]).toMatchObject({
      prompt: "First continued prompt",
      narration: "Actual fixture result",
      status: "done",
    });
    const old = commands.slice();
    await useSessionsStore
      .getState()
      .send("failed-result", "Do not launch another");
    expect(commands).toEqual(old);
  });

  it("reserves before publishing to a synchronous subscriber and waits for prompt ACK", async () => {
    let ack!: () => void;
    const commands: string[] = [];
    bridge.mockImplementation(async (command, args) => {
      commands.push(command);
      if (command === "transcript_append_turn")
        return new Promise<void>((resolve) => {
          ack = resolve;
        });
      if (command === "agent_session") {
        const terminal = done(null);
        (args as Call).onEvent.onmessage(terminal);
        return terminal;
      }
      return null;
    });
    let competing: Promise<void> | undefined;
    const unsub = useSessionsStore.subscribe((state) => {
      if (
        state.sessions.find((s) => s.id === "one")?.turns.length === 2 &&
        !competing
      ) {
        competing = state.send("one", "Competing prompt");
      }
    });
    const running = useSessionsStore
      .getState()
      .send("one", "First continued prompt");
    await vi.waitFor(() =>
      expect(commands).toEqual(["transcript_append_turn"]),
    );
    expect(current("one").running).toBe(true);
    expect(current("one").turns).toHaveLength(2);
    await competing;
    unsub();
    ack();
    await running;
    expect(commands.filter((c) => c === "agent_session")).toHaveLength(1);
    expect(current("one").turns).toHaveLength(2);
  });

  it("cancels before delayed MCP readiness and never launches or sends native cancel", async () => {
    let releaseIdentity!: (repo: string) => void;
    identity.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          releaseIdentity = resolve;
        }),
    );
    useSessionsStore.setState(({ sessions }) => ({
      sessions: sessions.map((s) =>
        s.id === "one" ? { ...s, mcpServers: ["fixture-mcp"] } : s,
      ),
    }));
    const commands: string[] = [];
    bridge.mockImplementation(async (command) => {
      commands.push(command);
      return null;
    });
    const running = useSessionsStore
      .getState()
      .send("one", "Cancel while MCP resolves");
    await vi.waitFor(() => expect(identity).toHaveBeenCalledTimes(1));
    expect(current("one").running).toBe(true);
    await useSessionsStore
      .getState()
      .send("one", "Competing while MCP resolves");
    const cancel = useSessionsStore.getState().cancel("one");
    releaseIdentity("/repo");
    await Promise.all([running, cancel]);
    expect(
      commands.filter((c) => c === "agent_session" || c === "agent_cancel"),
    ).toEqual([]);
    expect(
      commands.filter(
        (c) =>
          c === "transcript_append_turn" || c === "transcript_append_result",
      ),
    ).toEqual(["transcript_append_turn", "transcript_append_result"]);
    expect(current("one").running).toBe(false);
    expect(current("one").turns[1]).toMatchObject({
      status: "error",
      error: "Cancelled.",
    });
  });

  it("cancel intent retires before prompt ACK and is idempotent", async () => {
    let ack!: () => void;
    const commands: string[] = [];
    bridge.mockImplementation(async (command) => {
      commands.push(command);
      if (command === "transcript_append_turn")
        return new Promise<void>((resolve) => {
          ack = resolve;
        });
      return null;
    });
    const running = useSessionsStore
      .getState()
      .send("one", "Cancel while saving prompt");
    await vi.waitFor(() =>
      expect(commands).toEqual(["transcript_append_turn"]),
    );
    const cancel = useSessionsStore.getState().cancel("one");
    await useSessionsStore.getState().cancel("one");
    await useSessionsStore.getState().send("one", "Competing before ACK");
    ack();
    await Promise.all([running, cancel]);
    expect(commands).toEqual([
      "transcript_append_turn",
      "transcript_append_result",
    ]);
    expect(current("one").turns).toHaveLength(2);
    expect(current("one").running).toBe(false);
  });
});

describe("active turn cancellation persistence", () => {
  it("does not release running until both native cancellation and terminal ACK retire", async () => {
    useSessionsStore.setState({
      sessions: [session("cancel-active", "codex", "original")],
    });
    let resolveAgent!: (event: ReviewEvent) => void;
    let ackCancel!: () => void;
    let ackResult!: () => void;
    const commands: string[] = [];
    bridge.mockImplementation(async (command, args) => {
      commands.push(command);
      if (command === "agent_session")
        return new Promise<ReviewEvent>((resolve) => {
          resolveAgent = (event) => {
            (args as Call).onEvent.onmessage(event);
            resolve(event);
          };
        });
      if (command === "agent_review_cancel")
        return new Promise<void>((resolve) => {
          ackCancel = resolve;
        });
      if (command === "transcript_append_result")
        return new Promise<void>((resolve) => {
          ackResult = resolve;
        });
      return null;
    });
    const first = useSessionsStore
      .getState()
      .send("cancel-active", "Cancel real pending call");
    await vi.waitFor(() => expect(commands).toContain("agent_session"));
    const cancel = useSessionsStore.getState().cancel("cancel-active");
    await vi.waitFor(() => expect(commands).toContain("agent_review_cancel"));
    resolveAgent(done(null));
    await vi.waitFor(() =>
      expect(commands).toContain("transcript_append_result"),
    );
    await useSessionsStore.getState().send("cancel-active", "Before both ACKs");
    ackResult();
    await first;
    await useSessionsStore
      .getState()
      .send("cancel-active", "Before cancel ACK");
    expect(commands.filter((c) => c === "agent_session")).toHaveLength(1);
    ackCancel();
    await cancel;
    expect(current("cancel-active").running).toBe(false);
    expect(current("cancel-active").turns[1]).toMatchObject({
      status: "error",
      error: "Cancelled.",
    });
  });
});

describe("existing agent session target and recorded-cost semantics (not native Forge posting or token accounting)", () => {
  it("GE-AG-003 resumes only the chosen original Codex thread despite another active same-repo session, and blocks duplicate sends while running", async () => {
    let finish!: (event: ReviewEvent) => void;
    let request!: Call;
    bridge.mockImplementation(async (command: string, args?: unknown) => {
      if (command === "agent_session") {
        request = args as Call;
        return new Promise((resolve) => {
          finish = resolve;
        });
      }
      return null;
    });
    const untouched = structuredClone(current("two"));
    const turn = useSessionsStore
      .getState()
      .send("one", "Explain my selected review comment");
    await useSessionsStore.getState().send("one", "Duplicate while running");
    await vi.waitFor(() => expect(request).toBeDefined());
    expect(request).toMatchObject({
      agent: "codex",
      nativeSessionId: "native-original",
      sessionId: "app-one",
      worktreePath: "/repo/one",
      resume: true,
      userPrompt: "Explain my selected review comment",
    });
    expect(current("one").turns).toHaveLength(2);
    expect(current("two")).toEqual(untouched);
    request.onEvent.onmessage({
      kind: "nativeSession",
      id: "unexpected-rebind",
    });
    request.onEvent.onmessage(done(0.25));
    finish(done(0.25));
    await turn;
    expect(current("one").nativeSessionId).toBe("native-original");
    expect(current("one").turns[1]).toMatchObject({
      status: "done",
      costUsd: 0.25,
      narration: "Actual fixture result",
    });
    expect(current("two")).toEqual(untouched);
    expect(
      bridge.mock.calls.filter(([c]) => c === "agent_session"),
    ).toHaveLength(1);
    expect(
      bridge.mock.calls.filter(([c]) => c === "transcript_append_result"),
    ).toHaveLength(1);
    expect(worktree.create).not.toHaveBeenCalled();
  });
  it("GE-AG-003 preserves original session and checkout on failure, only an explicit retry resumes the same thread", async () => {
    let attempt = 0;
    bridge.mockImplementation(async (command: string, args?: unknown) => {
      if (command === "agent_session") {
        const request = args as Call;
        attempt++;
        if (attempt === 1) throw Error("fixture native session unavailable");
        const terminal = done(null);
        request.onEvent.onmessage(terminal);
        return terminal;
      }
      return null;
    });
    await useSessionsStore
      .getState()
      .send("one", "Discuss this review comment");
    expect(current("one").running).toBe(false);
    expect(current("one").turns[1]).toMatchObject({
      status: "error",
      costUsd: null,
    });
    expect(current("one").nativeSessionId).toBe("native-original");
    expect(useSessionsStore.getState().sessions.map((s) => s.id)).toEqual([
      "one",
      "two",
    ]);
    expect(worktree.create).not.toHaveBeenCalled();
    expect(worktree.commit).not.toHaveBeenCalled();
    await useSessionsStore
      .getState()
      .send("one", "Explicit retry of selected original thread");
    const calls = bridge.mock.calls
      .filter(([c]) => c === "agent_session")
      .map(([, a]) => a);
    expect(calls).toHaveLength(2);
    for (const call of calls)
      expect(call).toMatchObject({
        agent: "codex",
        nativeSessionId: "native-original",
        sessionId: "app-one",
        worktreePath: "/repo/one",
        resume: true,
      });
    expect(current("one").turns.map((x) => [x.status, x.costUsd])).toEqual([
      ["done", 0.125],
      ["error", null],
      ["done", null],
    ]);
    expect(worktree.create).not.toHaveBeenCalled();
  });
  it("GE-AG-004 duplicate terminal delivery and returned copy record cost once for the exact turn; unknown remains null", async () => {
    let attempt = 0;
    bridge.mockImplementation(async (command: string, args?: unknown) => {
      if (command === "agent_session") {
        const request = args as Call;
        attempt++;
        const terminal = done(attempt === 1 ? 0.25 : null);
        request.onEvent.onmessage(terminal);
        request.onEvent.onmessage(done(99));
        return terminal;
      }
      return null;
    });
    await useSessionsStore.getState().send("one", "Record cost once");
    await useSessionsStore
      .getState()
      .send("one", "Second actual turn no usage cost");
    const s = current("one");
    expect(s.turns.map((t) => t.costUsd)).toEqual([0.125, 0.25, null]);
    expect(sessionCost(s)).toBe(0.375);
    expect(estimateRunCost([s, { turns: [{ costUsd: null }] }])).toEqual({
      perSession: 0.375,
      sampleSize: 1,
    });
    const writes = bridge.mock.calls
      .filter(([c]) => c === "transcript_append_result")
      .map(([, a]) => a);
    expect(writes).toMatchObject([
      { id: "one", seq: 1, costUsd: 0.25 },
      { id: "one", seq: 2, costUsd: null },
    ]);
    expect(worktree.create).not.toHaveBeenCalled();
  });
});
