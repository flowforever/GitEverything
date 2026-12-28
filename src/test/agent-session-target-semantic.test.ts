import { beforeEach, describe, expect, it, vi } from "vitest";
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
  await useSessionsStore.getState().hydrate();
  bridge
    .mockReset()
    .mockImplementation(async (command: string) =>
      command === "transcript_load_all" ? [] : null,
    );
  worktree.commit.mockClear();
  worktree.create.mockClear();
  emit.mockClear();
  useSessionsStore.setState({
    sessions: [
      session("one", "codex", "native-original"),
      session("two", "claude"),
    ],
    activeId: "two",
    hydrated: true,
    creating: false,
    busyId: null,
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
