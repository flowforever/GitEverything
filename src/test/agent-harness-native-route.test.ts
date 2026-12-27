import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AgentReviewArgs,
  type AgentSessionArgs,
  type ReviewEvent,
  runAgentReview,
  runAgentSession,
} from "@/lib/ai/agent";
import type { HarnessSessionRef } from "@/lib/extensions/agent-harness-contract";
import {
  type NativeBuiltinActionApproval,
  NativeBuiltinHarnessRoute,
} from "@/lib/extensions/agent-harness-native-route";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/tauri/invoke", () => ({ invoke }));
vi.mock("@tauri-apps/api/core", () => ({ Channel: class {} }));
const checkout = "/synthetic/checkout";
const common = "/synthetic/repo/.git";
let current = true;
let identity = common;
let actualRoot = checkout;
let now = 10;
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
function scope(provider: "codex" | "claude" = "codex"): HarnessSessionRef {
  return {
    adapterId: `builtin.${provider}-turn`,
    accountId: "unverified-local-cli",
    connectionId: "conn-A",
    repoId: "repo-A",
    worktreeId: "worktree-A",
    generation: "gen-A",
    sessionId: "session-A",
  };
}
function route(
  mode: "review" | "session" = "session",
  provider: "codex" | "claude" = "codex",
) {
  const ref = scope(provider);
  return new NativeBuiltinHarnessRoute(
    {
      turn: {
        ref,
        runId: "run-A",
        mode,
        provider,
        approved: true,
        expiresAt: 1000,
        isCurrent: () => current,
      },
      checkoutPath: checkout,
      commonGitDir: common,
      legacyRequestId: mode === "session" ? ref.sessionId : "review-A",
    },
    () => now,
  );
}
function review(
  r?: NativeBuiltinHarnessRoute,
  patch: Partial<AgentReviewArgs> = {},
): AgentReviewArgs {
  return {
    kind: "codex",
    binPath: null,
    model: "synthetic",
    effort: "",
    systemPrompt: "system",
    userPrompt: "private synthetic prompt",
    repoPath: checkout,
    repoAware: true,
    reviewId: "review-A",
    onEvent: vi.fn(),
    harnessObservation: r,
    ...patch,
  };
}
function session(
  r?: NativeBuiltinHarnessRoute,
  patch: Partial<AgentSessionArgs> = {},
): AgentSessionArgs {
  return {
    agent: "codex",
    binPath: null,
    model: "synthetic",
    effort: "",
    systemPrompt: "system",
    userPrompt: "private synthetic prompt",
    worktreePath: checkout,
    sessionId: "session-A",
    resume: false,
    nativeSessionId: null,
    isolation: "host",
    readOnly: true,
    liveSteering: true,
    onEvent: vi.fn(),
    harnessObservation: r,
    ...patch,
  };
}
function approval(
  operation: NativeBuiltinActionApproval["operation"],
  patch: Partial<NativeBuiltinActionApproval> = {},
): NativeBuiltinActionApproval {
  return {
    ref: scope(),
    runId: "run-A",
    requestId: "request-A",
    operation,
    approved: true,
    expiresAt: 100,
    ...patch,
  };
}
const done: ReviewEvent = {
  kind: "done",
  text: "private result",
  isError: false,
  costUsd: 0.012,
};
type ChannelArgs = { onEvent: { onmessage: (event: ReviewEvent) => void } };
function setupNative() {
  let channels: ChannelArgs["onEvent"][] = [];
  let completions: ((value: ReviewEvent | null) => void)[] = [];
  invoke.mockImplementation((name: string, args: ChannelArgs) => {
    if (name === "validate_repo")
      return Promise.resolve({ root: actualRoot, name: "fixture" });
    if (name === "git_repo_identity") return Promise.resolve(identity);
    if (name === "agent_review" || name === "agent_session") {
      channels = [...channels, args.onEvent];
      return new Promise<ReviewEvent | null>((resolve) => {
        completions = [...completions, resolve];
      });
    }
    if (name === "agent_review_cancel" || name === "agent_session_steer")
      return Promise.resolve();
    throw new Error("unexpected native command " + name);
  });
  return {
    count: () => channels.length,
    emit: (event: ReviewEvent, index = 0) => channels[index].onmessage(event),
    settle: (value: ReviewEvent | null, index = 0) => completions[index](value),
  };
}
beforeEach(() => {
  invoke.mockReset();
  current = true;
  identity = common;
  actualRoot = checkout;
  now = 10;
});

describe("trusted opt-in existing native Harness route", () => {
  it("legacy Review without opt-in uses one original invocation and no new identity read", async () => {
    const native = setupNative(),
      args = review();
    const pending = runAgentReview(args);
    await vi.waitFor(() => expect(native.count()).toBe(1));
    native.emit(done);
    native.settle(done);
    expect(await pending).toEqual(done);
    expect(invoke.mock.calls.map(([name]) => name)).toEqual(["agent_review"]);
    expect(args.onEvent).toHaveBeenCalledTimes(1);
    expect(invoke.mock.calls[0][1]).not.toHaveProperty("harnessObservation");
  });
  it("one opt-in real Review entry observes exact native event and known cost, never prompt or raw transcript", async () => {
    const native = setupNative(),
      r = route("review"),
      args = review(r);
    const pending = runAgentReview(args);
    await vi.waitFor(() => expect(native.count()).toBe(1));
    native.emit({ kind: "delta", text: "private streamed text" });
    native.emit(done);
    native.settle(done);
    expect(await pending).toEqual(done);
    expect(
      invoke.mock.calls.filter(([name]) => name === "agent_review"),
    ).toHaveLength(1);
    const snapshot = await r.readCurrent();
    expect(snapshot?.state).toBe("completed");
    expect(snapshot?.usage).toMatchObject({
      costUsd: 0.012,
      costSource: "reported",
      inputTokens: null,
      subAgentUsage: "unknown",
    });
    expect(JSON.stringify(snapshot)).not.toContain("private");
    expect(args.onEvent).toHaveBeenCalledTimes(2);
    expect(r.capabilities().cancelRun).toBe(false);
    await expect(runAgentReview(review(r))).rejects.toThrow(
      "builtin-route-already-bound",
    );
    expect(native.count()).toBe(1);
  });
  it("Codex exact active session steering and cancel use original native request once; acknowledgement never completes", async () => {
    const native = setupNative(),
      r = route(),
      args = session(r);
    const pending = runAgentSession(args);
    await vi.waitFor(() => expect(native.count()).toBe(1));
    native.emit({ kind: "nativeSession", id: "native-A" });
    native.emit({ kind: "steeringReady", turnId: "turn-A" });
    expect(r.capabilities()).toEqual({
      cancelRun: true,
      steerActiveRun: true,
      originalExternalSessionVerified: false,
      accountVerified: false,
    });
    const draft = "actual authorized synthetic steer";
    const approve = approval("steerActiveRun", {
      expectedTurnId: "turn-A",
      draftSha256: digest(draft),
    });
    await expect(r.steer(approve, "wrong draft")).rejects.toThrow(
      "builtin-steering-draft-mismatch",
    );
    await expect(
      r.steer({ ...approve, expectedTurnId: "foreign" }, draft),
    ).rejects.toThrow();
    expect(
      invoke.mock.calls.filter(([name]) => name === "agent_session_steer"),
    ).toHaveLength(0);
    expect(await r.steer(approve, draft)).toMatchObject({
      state: "received",
      runId: "run-A",
      operation: "steerActiveRun",
    });
    expect(
      invoke.mock.calls.filter(([name]) => name === "agent_session_steer"),
    ).toEqual([
      [
        "agent_session_steer",
        { sessionId: "session-A", expectedTurnId: "turn-A", userPrompt: draft },
      ],
    ]);
    await expect(r.steer(approve, draft)).rejects.toThrow(
      "builtin-action-replay",
    );
    expect(native.count()).toBe(1);
    const cancelled = approval("cancelRun", { requestId: "cancel-A" });
    expect(await r.cancel(cancelled)).toMatchObject({
      state: "received",
      operation: "cancelRun",
    });
    expect((await r.readCurrent())?.state).toBe("working");
    expect(r.capabilities().steerActiveRun).toBe(false);
    expect(
      invoke.mock.calls.filter(([name]) => name === "agent_review_cancel"),
    ).toEqual([["agent_review_cancel", { reviewId: "session-A" }]]);
    native.settle(null);
    expect(await pending).toBeNull();
    expect((await r.readCurrent())?.state).toBe("cancelled");
    native.emit({
      kind: "done",
      text: "late result",
      isError: false,
      costUsd: 100,
    });
    expect((await r.readCurrent())?.usage.costUsd).toBeNull();
  });
  it("wrong checkout, provider, expired grant and same-route concurrent use cannot start a second native invocation", async () => {
    const native = setupNative();
    await expect(
      runAgentReview(review(route("review"), { repoPath: "/other" })),
    ).rejects.toThrow("builtin-turn-binding-mismatch");
    await expect(
      runAgentReview(review(route("review"), { kind: "claude" })),
    ).rejects.toThrow();
    identity = "/different/.git";
    await expect(runAgentReview(review(route("review")))).rejects.toThrow(
      "builtin-worktree-identity-mismatch",
    );
    identity = common;
    actualRoot = "/synthetic/sibling-same-common";
    await expect(runAgentReview(review(route("review")))).rejects.toThrow(
      "builtin-worktree-root-mismatch",
    );
    actualRoot = checkout;
    const expiring = route("review");
    now = 2000;
    await expect(runAgentReview(review(expiring))).rejects.toThrow(
      "builtin-route-stale",
    );
    now = 10;
    expect(native.count()).toBe(0);
    const r = route("review");
    const first = runAgentReview(review(r));
    await expect(runAgentReview(review(r))).rejects.toThrow(
      "builtin-route-already-bound",
    );
    await vi.waitFor(() => expect(native.count()).toBe(1));
    native.emit(done);
    native.settle(done);
    expect(await first).toEqual(done);
    expect((await r.readCurrent())?.state).toBe("completed");
  });
  it("stale active scope or wrong account/ref never reaches native control and legacy user event still delivers", async () => {
    const native = setupNative(),
      r = route(),
      args = session(r);
    const pending = runAgentSession(args);
    await vi.waitFor(() => expect(native.count()).toBe(1));
    native.emit({ kind: "steeringReady", turnId: "turn-A" });
    expect(r.capabilities().steerActiveRun).toBe(false);
    await expect(
      r.cancel(
        approval("cancelRun", { ref: { ...scope(), accountId: "other" } }),
      ),
    ).rejects.toThrow();
    identity = "/different/.git";
    await expect(r.cancel(approval("cancelRun"))).rejects.toThrow(
      "builtin-worktree-identity-mismatch",
    );
    expect(
      invoke.mock.calls.filter(([name]) => name === "agent_review_cancel"),
    ).toHaveLength(0);
    identity = common;
    expect(await r.readCurrent()).toBeNull();
    native.emit(done);
    native.settle(done);
    expect(await pending).toEqual(done);
    expect(args.onEvent).toHaveBeenCalledWith(done);
  });
});
