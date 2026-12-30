import { beforeEach, describe, expect, it, vi } from "vitest";
import { type AgentSession, useSessionsStore } from "@/features/sessions/store";
import type { AgentSessionArgs, ReviewEvent } from "@/lib/ai/agent";
import {
  AGENT_TURN_LIFECYCLE_CONTRIBUTION,
  AGENT_TURN_LIFECYCLE_ID,
  hostAgentTurnLifecycle,
} from "@/lib/extensions/agent-turn-lifecycle-adapter";

const external = vi.hoisted(() => ({
  run: vi.fn(),
  cancel: vi.fn(),
  commit: vi.fn(),
  appendTurn: vi.fn(),
  appendResult: vi.fn(),
  appendNativeSession: vi.fn(),
  load: vi.fn(),
}));
vi.mock("@/lib/ai/agent", async (original) => ({
  ...(await original<typeof import("@/lib/ai/agent")>()),
  runAgentSession: external.run,
  cancelAgentSession: external.cancel,
}));
vi.mock("@/lib/git/worktree", async (original) => ({
  ...(await original<typeof import("@/lib/git/worktree")>()),
  commitWorktreeAll: external.commit,
}));
vi.mock("@/features/sessions/persistence", async (original) => ({
  ...(await original<typeof import("@/features/sessions/persistence")>()),
  loadPersistedSessions: external.load.mockResolvedValue([]),
  appendTurn: external.appendTurn,
  appendResult: external.appendResult,
  appendNativeSession: external.appendNativeSession,
}));
vi.mock("@/features/sessions/watching", () => ({
  isWatchingAgentSurface: () => true,
}));

const host = hostAgentTurnLifecycle.resolve(AGENT_TURN_LIFECYCLE_ID);
const tool = {
  type: "tool" as const,
  tool: "read" as const,
  target: "file.ts",
};
const done = (text: string, isError = false): ReviewEvent => ({
  kind: "done",
  text,
  isError,
  costUsd: null,
});
const error = (partialText: string | null): ReviewEvent => ({
  kind: "error",
  message: "native failure",
  partialText,
  timedOut: false,
});

function seeded(agent: AgentSession["agent"]): AgentSession {
  return {
    id: `session-${agent}`,
    repoPath: "/fixture/repo",
    worktreePath: "/fixture/linked",
    branch: "fixture/branch",
    base: "base",
    headHash: "parent",
    claudeSessionId: "host-session",
    nativeSessionId: agent === "claude" ? undefined : `native-${agent}`,
    model: "fixture-model",
    effort: "high",
    isolation: "worktree",
    agent,
    running: false,
    kept: false,
    turns: [
      {
        prompt: "first",
        narration: "previous",
        status: "done",
        statusText: "",
        segments: [{ type: "text", text: "previous" }],
        commitHash: "parent",
        costUsd: null,
        error: null,
      },
    ],
  };
}
beforeEach(() => {
  external.run.mockReset();
  external.cancel.mockReset().mockResolvedValue(undefined);
  external.commit.mockReset().mockResolvedValue("checkpoint");
  external.appendTurn.mockReset().mockResolvedValue(undefined);
  external.appendResult.mockReset().mockResolvedValue(undefined);
  external.appendNativeSession.mockReset().mockResolvedValue(undefined);
  useSessionsStore.setState({ sessions: [], activeId: null, hydrated: true });
});

describe("host-owned native turn lifecycle presentation", () => {
  it("shares progress and refuses to treat identity/approval/control as presentation", () => {
    const current = { narration: "a", segments: [tool] };
    for (const adapter of [host.session, host.mrChat]) {
      expect(adapter(current, { kind: "delta", text: "b" })).toEqual({
        narration: "ab",
        segments: [tool, { type: "text", text: "b" }],
        statusText: "",
      });
      expect(adapter(current, { kind: "status", text: "reading" })).toEqual({
        statusText: "reading",
      });
      expect(
        adapter(current, { kind: "nativeSession", id: "foreign" }),
      ).toBeNull();
      expect(
        adapter(current, { kind: "steeringReady", turnId: "foreign" }),
      ).toBeNull();
      expect(
        adapter(current, {
          kind: "approvalRequested",
          id: "foreign",
          action: "execute",
          detail: "anything",
          turnScope: true,
        }),
      ).toBeNull();
    }
    expect(Object.isFrozen(host)).toBe(true);
    expect(AGENT_TURN_LIFECYCLE_CONTRIBUTION.externalExecutionAuthorized).toBe(
      false,
    );
    expect(() => hostAgentTurnLifecycle.resolve("external.harness")).toThrow();
    expect(external.run).not.toHaveBeenCalled();
  });

  it("preserves explicit terminal policies, whole message output, and unknown cost", () => {
    const empty = { narration: "", segments: [tool] };
    const session = host.session(empty, done("whole"));
    expect(session).toEqual({
      narration: "whole",
      segments: [tool, { type: "text", text: "whole" }],
      statusText: "",
      costUsd: null,
    });
    expect(session).not.toHaveProperty("status");
    expect(host.mrChat(empty, done("whole"))).toMatchObject({
      status: "done",
      narration: "whole",
      error: null,
      costUsd: null,
    });
    const streamed = {
      narration: "streamed",
      segments: [{ type: "text", text: "streamed" } as const],
    };
    expect(host.session(streamed, done("authoritative"))).not.toHaveProperty(
      "narration",
    );
    expect(host.mrChat(streamed, done("authoritative"))).toMatchObject({
      narration: "authoritative",
      status: "done",
    });
    expect(
      host.session(empty, done("failure reason", true)),
    ).not.toHaveProperty("narration");
    expect(host.mrChat(empty, done("failure reason", true))).toMatchObject({
      narration: "",
      status: "error",
    });
    expect(host.session(streamed, error("partial"))).not.toHaveProperty(
      "narration",
    );
    expect(host.mrChat(streamed, error("partial"))).toMatchObject({
      narration: "partial",
      status: "error",
    });
    expect(host.session(empty, error("partial"))).toMatchObject({
      narration: "partial",
      status: "error",
    });
  });

  it.each(["codex", "claude", "opencode"] as const)(
    "actual existing Session send projects %s native callback and awaits its own checkpoint",
    async (agent) => {
      const session = seeded(agent);
      useSessionsStore.setState({ sessions: [session], activeId: session.id });
      external.run.mockImplementation(async (args: AgentSessionArgs) => {
        expect(args).toMatchObject({
          agent,
          resume: true,
          worktreePath: session.worktreePath,
          sessionId: session.claudeSessionId,
          nativeSessionId: session.nativeSessionId ?? null,
          readOnly: false,
          model: session.model,
          effort: session.effort,
        });
        args.onEvent({ kind: "status", text: "reading" });
        args.onEvent({ kind: "tool", tool: "read", target: "file.ts" });
        if (agent !== "codex")
          args.onEvent({ kind: "delta", text: "streamed" });
        args.onEvent(done(agent === "codex" ? "whole" : "streamed"));
        expect(useSessionsStore.getState().sessions[0].turns[1].status).toBe(
          "running",
        );
        expect(external.commit).not.toHaveBeenCalled();
      });
      external.commit.mockImplementation(async () => {
        expect(useSessionsStore.getState().sessions[0].turns[1].status).toBe(
          "committing",
        );
        return "checkpoint";
      });
      await useSessionsStore.getState().send(session.id, "next");
      const saved = useSessionsStore.getState().sessions[0];
      expect(saved.nativeSessionId).toBe(session.nativeSessionId);
      expect(saved.turns[0]).toEqual(session.turns[0]);
      expect(saved.turns[1]).toMatchObject({
        narration: agent === "codex" ? "whole" : "streamed",
        segments: [
          tool,
          { type: "text", text: agent === "codex" ? "whole" : "streamed" },
        ],
        status: "done",
        commitHash: "checkpoint",
        costUsd: null,
        error: null,
      });
      expect(saved.running).toBe(false);
      expect(external.commit).toHaveBeenCalledExactlyOnceWith(
        "/fixture/linked",
        "next",
      );
      expect(external.appendResult).toHaveBeenCalledTimes(1);
    },
  );

  it("actual Session failure retains partial text without checkpoint or rebinding", async () => {
    const session = seeded("codex");
    useSessionsStore.setState({ sessions: [session], activeId: session.id });
    external.run.mockImplementation(async (args: AgentSessionArgs) => {
      args.onEvent({ kind: "nativeSession", id: "unrelated" });
      args.onEvent(error("partial"));
    });
    await useSessionsStore.getState().send(session.id, "next");
    const saved = useSessionsStore.getState().sessions[0];
    expect(saved.nativeSessionId).toBe(session.nativeSessionId);
    expect(saved.turns[1]).toMatchObject({
      narration: "partial",
      status: "error",
      error: "native failure",
      commitHash: null,
    });
    expect(saved.running).toBe(false);
    expect(external.commit).not.toHaveBeenCalled();
    expect(external.appendNativeSession).not.toHaveBeenCalled();
  });
  it("actual late cancelled turn cannot rebind or finish the replacement turn", async () => {
    const session = { ...seeded("opencode"), nativeSessionId: undefined };
    useSessionsStore.setState({ sessions: [session], activeId: session.id });
    const pending: { args: AgentSessionArgs; finish: () => void }[] = [];
    const deferred = () => {
      let resolve: () => void = () => {
        throw new Error("Deferred fixture was not initialized.");
      };
      const promise = new Promise<void>((done) => {
        resolve = done;
      });
      return { promise, resolve };
    };
    const arrivals = [deferred(), deferred()];
    const terminalWriteStarted = deferred();
    const terminalWriteReleased = deferred();
    external.appendResult.mockImplementationOnce(async () => {
      terminalWriteStarted.resolve();
      await terminalWriteReleased.promise;
    });
    external.run.mockImplementation(
      (args: AgentSessionArgs) =>
        new Promise<void>((finish) => {
          pending.push({ args, finish });
          arrivals[pending.length - 1]?.resolve();
        }),
    );
    const first = useSessionsStore.getState().send(session.id, "A");
    // The durable prompt append must finish before the native launch.
    await arrivals[0].promise;
    expect(pending).toHaveLength(1);
    expect(external.appendTurn).toHaveBeenCalledExactlyOnceWith(
      session.id,
      1,
      "A",
      session.model,
    );
    await useSessionsStore.getState().cancel(session.id);
    expect(external.cancel).toHaveBeenCalledExactlyOnceWith(
      session.claudeSessionId,
    );
    expect(useSessionsStore.getState().sessions[0].running).toBe(true);
    // A native cancel acknowledgment is NOT retirement: do not launch or
    // append another turn until the original terminal is durably recorded.
    await useSessionsStore.getState().send(session.id, "too early");
    expect(pending).toHaveLength(1);
    expect(external.appendTurn).toHaveBeenCalledTimes(1);
    expect(useSessionsStore.getState().sessions[0].turns).toHaveLength(2);

    pending[0].args.onEvent({ kind: "nativeSession", id: "cancelled-id" });
    expect(
      useSessionsStore.getState().sessions[0].nativeSessionId,
    ).toBeUndefined();
    pending[0].args.onEvent(error("late partial"));
    pending[0].finish();
    await terminalWriteStarted.promise;
    const terminalWhileWriting = structuredClone(
      useSessionsStore.getState().sessions[0].turns[1],
    );
    // The native promise settled, but the durable terminal write has not.
    // A delayed packet must not rewrite the terminal snapshot being stored.
    pending[0].args.onEvent({ kind: "delta", text: "stale during write" });
    pending[0].args.onEvent({
      kind: "nativeSession",
      id: "stale-during-write",
    });
    expect(useSessionsStore.getState().sessions[0].turns[1]).toEqual(
      terminalWhileWriting,
    );
    await useSessionsStore.getState().send(session.id, "still too early");
    expect(pending).toHaveLength(1);
    expect(external.appendTurn).toHaveBeenCalledTimes(1);
    terminalWriteReleased.resolve();
    await first;
    const retired = useSessionsStore.getState().sessions[0];
    expect(retired.running).toBe(false);
    expect(retired.nativeSessionId).toBeUndefined();
    expect(retired.turns[1]).toMatchObject({
      prompt: "A",
      status: "error",
      error: "Cancelled.",
      narration: "late partial",
    });
    expect(external.appendResult).toHaveBeenCalledTimes(1);
    expect(external.appendResult.mock.calls[0].slice(0, 4)).toEqual([
      session.id,
      1,
      "error",
      "late partial",
    ]);
    expect(external.appendResult.mock.calls[0].at(-1)).toBe("Cancelled.");
    expect(external.commit).not.toHaveBeenCalled();
    const previousTerminal = structuredClone(retired.turns[1]);

    const replacement = useSessionsStore.getState().send(session.id, "B");
    await arrivals[1].promise;
    expect(pending).toHaveLength(2);
    // A retired native command may still deliver channel callbacks. These
    // cannot rebind the new turn, finish it, or mutate the persisted old turn.
    pending[0].args.onEvent({ kind: "nativeSession", id: "late-id" });
    pending[0].args.onEvent({ kind: "delta", text: "stale delta" });
    pending[0].args.onEvent(error("stale terminal"));
    pending[0].args.onEvent(done("stale success"));
    const current = useSessionsStore.getState().sessions[0];
    expect(current.running).toBe(true);
    expect(current.nativeSessionId).toBeUndefined();
    expect(current.turns[1]).toEqual(previousTerminal);
    expect(current.turns[2]).toMatchObject({
      prompt: "B",
      status: "running",
      narration: "",
    });
    expect(external.appendResult).toHaveBeenCalledTimes(1);
    expect(external.appendNativeSession).not.toHaveBeenCalled();
    expect(external.commit).not.toHaveBeenCalled();
    pending[1].args.onEvent({
      kind: "nativeSession",
      id: "replacement-native",
    });
    pending[1].args.onEvent({ kind: "delta", text: "replacement" });
    pending[1].args.onEvent(done("replacement"));
    pending[1].finish();
    await replacement;
    const completed = useSessionsStore.getState().sessions[0];
    expect(completed.nativeSessionId).toBe("replacement-native");
    expect(completed.turns[2]).toMatchObject({
      prompt: "B",
      narration: "replacement",
      status: "done",
      commitHash: "checkpoint",
    });
    expect(external.appendNativeSession).toHaveBeenCalledExactlyOnceWith(
      session.id,
      "replacement-native",
    );
    expect(external.appendResult).toHaveBeenCalledTimes(2);
    expect(external.commit).toHaveBeenCalledExactlyOnceWith(
      "/fixture/linked",
      "B",
    );
  });
});
