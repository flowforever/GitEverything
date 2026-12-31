import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AgentReviewArgs,
  type AgentSessionArgs,
  cancelAgentReview,
  cancelAgentSession,
  type ReviewEvent,
  runAgentReview,
  runAgentSession,
  steerAgentSession,
} from "@/lib/ai/agent";
import type { HarnessSessionRef } from "@/lib/extensions/agent-harness-contract";
import {
  type NativeBuiltinActionApproval,
  type NativeBuiltinControlEvent,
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
  generation = "gen-A",
  runId = "run-A",
) {
  const ref = { ...scope(provider), generation };
  return new NativeBuiltinHarnessRoute(
    {
      turn: {
        ref,
        runId,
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
type ChannelArgs = {
  onEvent: { onmessage: (event: ReviewEvent) => void };
  nativeControl?: { onmessage: (event: NativeBuiltinControlEvent) => void };
  handle?: string;
  action?: { kind: string };
};
function setupNative(blockFirstValidation = false) {
  let releaseValidation!: () => void;
  const validation = new Promise<void>((resolve) => {
    releaseValidation = resolve;
  });
  let validations = 0;
  let channels: ChannelArgs["onEvent"][] = [];
  const controls: ChannelArgs["nativeControl"][] = [];
  let completions: ((value: ReviewEvent | null) => void)[] = [];
  invoke.mockImplementation((name: string, args: ChannelArgs) => {
    if (name === "validate_repo") {
      validations++;
      if (blockFirstValidation && validations === 1)
        return validation.then(() => ({ root: actualRoot, name: "fixture" }));
      return Promise.resolve({ root: actualRoot, name: "fixture" });
    }
    if (name === "git_repo_identity") return Promise.resolve(identity);
    if (name === "agent_review" || name === "agent_session") {
      channels = [...channels, args.onEvent];
      controls.push(args.nativeControl);
      return new Promise<ReviewEvent | null>((resolve) => {
        completions = [...completions, resolve];
      });
    }
    if (name === "agent_native_run_control")
      return Promise.resolve({
        handle: args.handle,
        kind: args.action?.kind,
        state: args.action?.kind === "cancel" ? "signalled" : "acknowledged",
      });
    if (name === "agent_review_cancel" || name === "agent_session_steer")
      return Promise.resolve();
    throw new Error("unexpected native command " + name);
  });
  return {
    count: () => channels.length,
    emitControl: (event: NativeBuiltinControlEvent, index = 0) =>
      controls[index]?.onmessage(event),
    validations: () => validations,
    releaseValidation,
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
  it("active Codex metadata is passive: exact approval cannot invoke reusable-id control", async () => {
    const native = setupNative(),
      r = route(),
      args = session(r);
    const pending = runAgentSession(args);
    await vi.waitFor(() => expect(native.count()).toBe(1));
    native.emit({ kind: "nativeSession", id: "native-A" });
    native.emit({ kind: "steeringReady", turnId: "turn-A" });
    expect((await r.readCurrent())?.steeringReady).toBe(true);
    expect(r.capabilities()).toEqual({
      cancelRun: false,
      steerActiveRun: false,
      originalExternalSessionVerified: false,
      accountVerified: false,
    });
    const draft = "actual authorized synthetic steer";
    const approve = approval("steerActiveRun", {
      expectedTurnId: "turn-A",
      draftSha256: digest(draft),
    });
    await expect(r.steer(approve, draft)).rejects.toThrow(
      "builtin-native-run-handle-required",
    );
    await expect(r.cancel(approval("cancelRun"))).rejects.toThrow(
      "builtin-native-run-handle-required",
    );
    expect(
      invoke.mock.calls.filter(
        ([name]) =>
          name === "agent_review_cancel" || name === "agent_session_steer",
      ),
    ).toHaveLength(0);
    expect((await r.readCurrent())?.state).toBe("working");
    native.settle(null); // original legacy run independently returned cancellation
    expect(await pending).toBeNull();
    expect((await r.readCurrent())?.state).toBe("cancelled");
    native.emit({
      kind: "done",
      text: "late result",
      isError: false,
      costUsd: 100,
    });
    expect((await r.readCurrent())?.usage.costUsd).toBeNull();
    // A second generation reuses the stable native session/request ID.
    const next = route("session", "codex", "gen-B", "run-B");
    const second = runAgentSession(session(next));
    await vi.waitFor(() => expect(native.count()).toBe(2));
    native.emit({ kind: "nativeSession", id: "native-B" }, 1);
    native.emit({ kind: "steeringReady", turnId: "turn-B" }, 1);
    await expect(r.cancel(approval("cancelRun"))).rejects.toThrow(
      "builtin-native-run-handle-required",
    );
    await expect(r.steer(approve, draft)).rejects.toThrow(
      "builtin-native-run-handle-required",
    );
    expect(
      invoke.mock.calls.filter(
        ([name]) =>
          name === "agent_review_cancel" || name === "agent_session_steer",
      ),
    ).toHaveLength(0);
    native.emit(done, 1);
    native.settle(done, 1);
    expect(await second).toEqual(done);
    expect(await next.readCurrent()).toMatchObject({
      state: "completed",
      runId: "run-B",
      ref: { generation: "gen-B", sessionId: "session-A" },
    });
  });
  it("separate exact native control receipts cannot grant stale or foreign operations", async () => {
    const native = setupNative(),
      r = route(),
      args = session(r);
    const pending = runAgentSession(args);
    await vi.waitFor(() => expect(native.count()).toBe(1));
    const handle = "12345678-1234-4234-8234-123456789abc";
    const ready = {
      kind: "ready",
      handle,
      legacyId: "session-A",
      provider: "codex",
      mode: "session",
      turnId: "turn-exact",
    } as const;
    native.emitControl({ ...ready, legacyId: "session-foreign" });
    expect(r.capabilities().cancelRun).toBe(false);
    native.emitControl(ready);
    expect(r.capabilities().steerActiveRun).toBe(true);
    native.emitControl({
      kind: "retired",
      handle: "12345678-1234-4234-8234-123456789abd",
    });
    expect(r.capabilities().cancelRun).toBe(true);
    expect(args.onEvent).not.toHaveBeenCalled();
    const draft = "synthetic exact follow-up";
    const approve = approval("steerActiveRun", {
      expectedTurnId: "turn-exact",
      draftSha256: digest(draft),
    });
    await expect(
      r.steer({ ...approve, expectedTurnId: "turn-foreign" }, draft),
    ).rejects.toThrow("builtin-native-control-draft-invalid");
    await expect(r.steer(approve, draft)).resolves.toMatchObject({
      state: "acknowledged",
    });
    expect(invoke).toHaveBeenCalledWith("agent_native_run_control", {
      handle,
      action: { kind: "steer", expectedTurnId: "turn-exact", draft },
    });
    await expect(r.steer(approve, draft)).rejects.toThrow(
      "builtin-native-control-approval-invalid",
    );
    await expect(
      r.cancel(approval("cancelRun", { requestId: "request-stop" })),
    ).resolves.toMatchObject({ state: "signalled" });
    expect(invoke).toHaveBeenCalledWith("agent_native_run_control", {
      handle,
      action: { kind: "cancel" },
    });
    expect(r.capabilities().cancelRun).toBe(false);
    expect((await r.readCurrent())?.state).not.toBe("cancelled");
    native.emitControl({ kind: "retired", handle });
    native.settle(null);
    expect(await pending).toBeNull();
    expect((await r.readCurrent())?.state).toBe("cancelled");
  });
  it("existing explicit legacy control commands retain their exact IPC shape", async () => {
    setupNative();
    await cancelAgentReview("review-A");
    await cancelAgentSession("session-A");
    await steerAgentSession("session-A", "turn-A", "synthetic draft");
    expect(invoke.mock.calls).toEqual([
      ["agent_review_cancel", { reviewId: "review-A" }],
      ["agent_review_cancel", { reviewId: "session-A" }],
      [
        "agent_session_steer",
        {
          sessionId: "session-A",
          expectedTurnId: "turn-A",
          userPrompt: "synthetic draft",
        },
      ],
    ]);
  });
  it("Review captures every IPC field and original callback before delayed identity validation", async () => {
    const native = setupNative(true),
      r = route("review");
    const args = review(r, {
      mcpSelf: false,
      timeoutSecs: 60,
      timeoutConfigurable: true,
    });
    const originalHandler = args.onEvent;
    const pending = runAgentReview(args);
    await vi.waitFor(() => expect(native.validations()).toBe(1));
    expect(native.count()).toBe(0);
    Object.assign(args, {
      kind: "claude",
      binPath: "/other/bin",
      model: "other",
      effort: "high",
      systemPrompt: "other",
      userPrompt: "other",
      repoPath: "/other",
      repoAware: false,
      mcpSelf: true,
      timeoutSecs: 999,
      timeoutConfigurable: false,
      reviewId: "foreign",
      harnessObservation: route("review"),
      onEvent: vi.fn(),
    });
    native.releaseValidation();
    await vi.waitFor(() => expect(native.count()).toBe(1));
    expect(
      invoke.mock.calls.find(([name]) => name === "agent_review")?.[1],
    ).toEqual({
      kind: "codex",
      binPath: null,
      model: "synthetic",
      effort: "",
      systemPrompt: "system",
      userPrompt: "private synthetic prompt",
      repoPath: checkout,
      repoAware: true,
      mcpSelf: false,
      timeoutSecs: 60,
      timeoutConfigurable: true,
      reviewId: "review-A",
      onEvent: expect.any(Object),
      nativeControl: expect.any(Object),
    });
    native.emit(done);
    native.settle(done);
    expect(await pending).toEqual(done);
    expect(originalHandler).toHaveBeenCalledWith(done);
    expect(args.onEvent).not.toHaveBeenCalled();
  });
  it("Session deep-copies every IPC field and nested MCP/image payload before delayed identity validation", async () => {
    const native = setupNative(true),
      r = route();
    const args = session(r, {
      fork: false,
      permissionMode: "read-only",
      web: false,
      mcpSelf: true,
      mcpSelfRemote: "origin",
      codexApproval: "ask",
      mcpServers: [
        {
          id: "fixture",
          name: "fixture",
          description: "original synthetic metadata",
          enabled: true,
          transport: "stdio",
          command: "synthetic",
          args: ["original"],
          env: [{ key: "E", value: "one" }],
          url: "",
          headers: [{ key: "H", value: "one" }],
          secretKeys: ["E"],
          repoOverrides: { [common]: "optional" },
        },
      ],
      inputImages: [{ mime: "image/png", base64: "AAAA" }],
    });
    const originalHandler = args.onEvent;
    const pending = runAgentSession(args);
    await vi.waitFor(() => expect(native.validations()).toBe(1));
    expect(native.count()).toBe(0);
    const mcp = args.mcpServers![0];
    mcp.description = "foreign";
    mcp.command = "foreign";
    mcp.args[0] = "foreign";
    mcp.env[0].value = "foreign";
    mcp.headers[0].value = "foreign";
    mcp.secretKeys[0] = "foreign";
    mcp.repoOverrides![common] = "off";
    args.mcpServers!.push(mcp);
    args.inputImages![0].base64 = "BBBB";
    args.inputImages!.push({ mime: "image/jpeg", base64: "CCCC" });
    Object.assign(args, {
      agent: "claude",
      binPath: "/foreign/bin",
      model: "foreign",
      effort: "high",
      systemPrompt: "foreign",
      userPrompt: "foreign",
      worktreePath: "/foreign",
      sessionId: "foreign",
      resume: true,
      fork: true,
      readOnly: false,
      permissionMode: "full-access",
      web: true,
      isolation: "container",
      nativeSessionId: "foreign",
      mcpServers: [],
      mcpSelf: false,
      mcpSelfRemote: "upstream",
      inputImages: [],
      liveSteering: false,
      codexApproval: "auto-review",
      harnessObservation: route(),
      onEvent: vi.fn(),
    });
    native.releaseValidation();
    await vi.waitFor(() => expect(native.count()).toBe(1));
    expect(
      invoke.mock.calls.find(([name]) => name === "agent_session")?.[1],
    ).toEqual({
      agent: "codex",
      binPath: null,
      model: "synthetic",
      effort: "",
      systemPrompt: "system",
      userPrompt: "private synthetic prompt",
      worktreePath: checkout,
      sessionId: "session-A",
      resume: false,
      fork: false,
      readOnly: true,
      permissionMode: "read-only",
      web: false,
      isolation: "host",
      nativeSessionId: null,
      mcpServers: [
        {
          id: "fixture",
          name: "fixture",
          description: "original synthetic metadata",
          enabled: true,
          transport: "stdio",
          command: "synthetic",
          args: ["original"],
          env: [{ key: "E", value: "one" }],
          url: "",
          headers: [{ key: "H", value: "one" }],
          secretKeys: ["E"],
          repoOverrides: { [common]: "optional" },
        },
      ],
      mcpSelf: true,
      mcpSelfRemote: "origin",
      inputImages: [{ mime: "image/png", base64: "AAAA" }],
      liveSteering: true,
      codexApproval: "ask",
      onEvent: expect.any(Object),
      nativeControl: expect.any(Object),
    });
    native.emit(done);
    native.settle(done);
    expect(await pending).toEqual(done);
    expect(originalHandler).toHaveBeenCalledWith(done);
    expect(args.onEvent).not.toHaveBeenCalled();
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
      "builtin-native-run-handle-required",
    );
    expect(await r.readCurrent()).toBeNull();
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
