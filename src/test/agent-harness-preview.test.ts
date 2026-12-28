import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  type BuiltinHookReadGrant,
  hookAdapterDescriptor,
  normalizeBuiltinHookSnapshot,
  previewHarnessAvailability,
  readBuiltinHookSnapshot,
} from "@/lib/extensions/agent-harness-builtin";
import {
  HARNESS_CAPABILITIES,
  type HarnessCapability,
  HarnessJsonlReader,
  type HarnessScope,
  type HarnessSessionRef,
  MAX_HARNESS_FRAME_BYTES,
  validateHarnessFrame,
} from "@/lib/extensions/agent-harness-contract";
import {
  deliverHarnessFrame,
  HarnessPreviewConnection,
} from "@/lib/extensions/agent-harness-preview";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/tauri/invoke", () => ({ invoke }));
const scope: HarnessScope = {
  adapterId: "fixture.protocol",
  connectionId: "connection-A",
  accountId: "account-A",
  repoId: "repo-A",
  worktreeId: "tree-A",
  generation: "gen-A",
};
const ref: HarnessSessionRef = { ...scope, sessionId: "session-A" };
const time = "2026-01-01T00:00:00.000Z",
  transport = "fixture-transport";
const hello = {
  type: "hello",
  protocolVersion: 1,
  transportId: transport,
  scope,
  capabilities: HARNESS_CAPABILITIES,
};
function setup(caps: readonly HarnessCapability[] = HARNESS_CAPABILITIES) {
  const connection = new HarnessPreviewConnection(
    {
      scope,
      transportId: transport,
      consent: true,
      expiresAt: 100,
      capabilities: caps,
    },
    () => 1,
  );
  connection.handshake(hello, transport);
  connection.registerVerifiedSession(ref, "external", time);
  return connection;
}
const event = (
  seq: number,
  kind: string,
  payload: unknown,
  patch: Record<string, unknown> = {},
) => ({
  ...ref,
  type: "event",
  eventId: "event-" + seq,
  runId: "run-A",
  seq,
  observedAt: "2026-01-01T00:00:0" + seq + ".000Z",
  kind,
  payload,
  ...patch,
});
const started = event(1, "run.started", {});
const receipt = (state: string, patch: Record<string, unknown> = {}) => ({
  ...ref,
  type: "receipt",
  requestId: "cancel-A",
  runId: "run-A",
  operation: "cancelRun",
  state,
  ...patch,
});
const encode = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value) + "\n");
describe("Agent Harness preview contract", () => {
  it("strict UTF-8 JSONL accepts chunked frames and refuses malformed/ambiguous/truncated input", () => {
    const reader = new HarnessJsonlReader(),
      bytes = encode(hello);
    expect(reader.push(bytes.slice(0, 23))).toEqual([]);
    expect(reader.push(bytes.slice(23))).toEqual([validateHarnessFrame(hello)]);
    reader.finish();
    for (const invalid of [
      '{"type":"hello","type":"event"}\n',
      '{"constructor":1}\n',
      "{invalid}\n",
      "\n",
      "{}\r\n",
      JSON.stringify({ ...hello, extra: 1 }) + "\n",
      JSON.stringify({ ...hello, protocolVersion: 2 }) + "\n",
      '{"type":"hello","\\u0074ype":"event"}\n',
    ]) {
      const r = new HarnessJsonlReader();
      expect(() => r.push(new TextEncoder().encode(invalid))).toThrow();
      expect(() => r.push(bytes)).toThrow("transport-closed");
    }
    expect(() =>
      new HarnessJsonlReader().push(Uint8Array.from([0xc3, 0x28, 10])),
    ).toThrow();
    expect(() =>
      new HarnessJsonlReader().push(
        new Uint8Array(MAX_HARNESS_FRAME_BYTES + 1),
      ),
    ).toThrow();
    const partial = new HarnessJsonlReader();
    partial.push(bytes.slice(0, -1));
    expect(() => partial.finish()).toThrow("truncated-jsonl");
  });
  it("host authorization intersects capabilities and refuses transport/account/repo/worktree/generation mismatches", () => {
    expect(
      () =>
        new HarnessPreviewConnection(
          {
            scope,
            transportId: transport,
            consent: false,
            expiresAt: 100,
            capabilities: [],
          },
          () => 1,
        ),
    ).toThrow("consent-required");
    const conn = new HarnessPreviewConnection(
      {
        scope,
        transportId: transport,
        consent: true,
        expiresAt: 100,
        capabilities: ["discoverExternalSessions", "subscribeEvents"],
      },
      () => 1,
    );
    for (const field of [
      "adapterId",
      "connectionId",
      "accountId",
      "repoId",
      "worktreeId",
      "generation",
    ]) {
      expect(() =>
        conn.handshake(
          { ...hello, scope: { ...scope, [field]: "foreign" } },
          transport,
        ),
      ).toThrow("transport-identity-mismatch");
    }
    expect(() => conn.handshake(hello, "foreign")).toThrow(
      "transport-identity-mismatch",
    );
    expect(conn.handshake(hello, transport)).toEqual([
      "discoverExternalSessions",
      "subscribeEvents",
    ]);
    conn.registerVerifiedSession(ref, "external", time);
    expect(conn.accept(started, "foreign")).toBe("rejected");
    expect(conn.accept(started, transport)).toBe("accepted");
    expect(
      conn.accept(event(2, "edit.intent", { paths: ["src/a.ts"] }), transport),
    ).toBe("rejected");
    expect(() =>
      conn.authorizeIntent(ref, "cancelRun", "run-A", "cancel-A", true),
    ).toThrow("operation-not-authorized");
  });
  it("exact two sessions don't cross-talk; duplicates, sequence gaps, stale events and reconnect require exact cursor", () => {
    const conn = setup(),
      other = { ...ref, sessionId: "session-B" };
    conn.registerVerifiedSession(other, "external", time);
    expect(conn.accept(started, transport)).toBe("accepted");
    expect(conn.accept(started, transport)).toBe("duplicate");
    expect(conn.accept({ ...started, kind: "heartbeat" }, transport)).toBe(
      "rejected",
    );
    expect(conn.accept({ ...started, eventId: "stale" }, transport)).toBe(
      "stale",
    );
    for (const field of [
      "accountId",
      "repoId",
      "worktreeId",
      "generation",
      "sessionId",
      "connectionId",
    ]) {
      expect(
        conn.accept(
          { ...event(2, "heartbeat", {}), [field]: "foreign" },
          transport,
        ),
      ).toBe("rejected");
    }
    expect(conn.accept(event(3, "heartbeat", {}), transport)).toBe("gap");
    expect(conn.read(ref)?.session.state).toBe("disconnected");
    expect(conn.read(other)?.session.state).toBe("unknown");
    expect(conn.accept(event(2, "heartbeat", {}), transport)).toBe("gap");
    conn.disconnect();
    conn.handshake(hello, transport);
    const snapshot = {
      state: "working" as const,
      runId: "run-A",
      lastSeenAt: "2026-01-01T00:00:03.000Z",
      lastSeq: 3,
    };
    expect(() =>
      conn.resyncVerifiedSession(ref, { ...snapshot, lastSeq: 0 }),
    ).toThrow();
    expect(() =>
      conn.resyncVerifiedSession({ ...ref, repoId: "foreign" }, snapshot),
    ).toThrow();
    conn.resyncVerifiedSession(ref, snapshot);
    expect(conn.accept(event(2, "heartbeat", {}), transport)).toBe("stale");
    expect(conn.accept(event(4, "heartbeat", {}), transport)).toBe("accepted");
    expect(conn.read(other)?.session.state).toBe("disconnected");
  });
  it("cancel receipt is not terminal; exact idempotency and actual terminal prevent late old-run events", () => {
    const conn = setup();
    conn.accept(started, transport);
    expect(() =>
      conn.authorizeIntent(ref, "cancelRun", "run-A", "cancel-A", false),
    ).toThrow();
    expect(() =>
      conn.authorizeIntent(ref, "cancelRun", "wrong-run", "cancel-A", true),
    ).toThrow();
    expect(
      conn.authorizeIntent(ref, "cancelRun", "run-A", "cancel-A", true).ref,
    ).toEqual(ref);
    expect(() =>
      conn.authorizeIntent(ref, "cancelRun", "run-A", "cancel-A", true),
    ).toThrow("duplicate-request-or-limit");
    expect(
      conn.acceptReceipt(
        receipt("received", { sessionId: "wrong" }),
        transport,
      ),
    ).toBe("rejected");
    expect(conn.acceptReceipt(receipt("received"), "foreign")).toBe("rejected");
    expect(conn.acceptReceipt(receipt("received"), transport)).toBe("accepted");
    expect(conn.acceptReceipt(receipt("received"), transport)).toBe(
      "duplicate",
    );
    expect(conn.acceptReceipt(receipt("handled"), transport)).toBe("accepted");
    expect(conn.read(ref)?.session.state).toBe("working");
    expect(conn.acceptReceipt(receipt("queued"), transport)).toBe("rejected");
    expect(
      conn.accept(event(2, "run.ended", { state: "cancelled" }), transport),
    ).toBe("accepted");
    expect(conn.read(ref)?.session.state).toBe("cancelled");
    expect(
      conn.accept(event(3, "message.delta", { text: "late" }), transport),
    ).toBe("stale");
    expect(
      conn.accept(event(3, "run.started", {}, { runId: "run-B" }), transport),
    ).toBe("accepted");
    expect(
      conn.accept(event(4, "run.ended", { state: "completed" }), transport),
    ).toBe("stale");
    expect(conn.read(ref)?.session.runId).toBe("run-B");
  });
  it("usage retains missing fields and separates estimated snapshots, request attempts and subagent availability", () => {
    const conn = setup();
    conn.accept(started, transport);
    const usage = {
      requestId: "rq",
      attempt: 1,
      source: "reported",
      input: 5,
      output: null,
      cache: null,
      reasoning: null,
      costUsd: null,
      agent: "unknown",
      agentSessionId: null,
    };
    expect(conn.accept(event(2, "usage.updated", usage), transport)).toBe(
      "accepted",
    );
    expect(
      conn.accept(event(3, "usage.updated", { ...usage, input: 7 }), transport),
    ).toBe("accepted");
    expect(
      conn.accept(
        event(4, "usage.updated", {
          ...usage,
          source: "estimated",
          costUsd: 0.01,
        }),
        transport,
      ),
    ).toBe("accepted");
    expect(
      conn.accept(
        event(5, "usage.updated", { ...usage, attempt: 2 }),
        transport,
      ),
    ).toBe("accepted");
    expect(conn.read(ref)?.usage).toHaveLength(3);
    expect(conn.read(ref)?.usage[0]).toMatchObject({
      input: 7,
      output: null,
      costUsd: null,
    });
    const reduced = setup([
      "discoverExternalSessions",
      "subscribeEvents",
      "usage",
    ]);
    reduced.accept(started, transport);
    expect(
      reduced.accept(
        event(2, "usage.updated", {
          ...usage,
          agent: "subagent",
          agentSessionId: "sub",
        }),
        transport,
      ),
    ).toBe("rejected");
    expect(() =>
      conn.accept(
        event(6, "usage.updated", { ...usage, input: -1 }),
        transport,
      ),
    ).toThrow();
  });
  it("binds message approval to an exact draft digest and keeps private host extras out of adapter-visible identity", () => {
    const conn = setup();
    conn.accept(started, transport);
    expect(() =>
      conn.authorizeIntent(ref, "sendMessage", "run-A", "send-A", true),
    ).toThrow("exact-approved-draft-required");
    expect(() =>
      conn.authorizeIntent(
        ref,
        "sendMessage",
        "run-A",
        "send-A",
        false,
        "a".repeat(64),
      ),
    ).toThrow("operation-not-authorized");
    const intent = conn.authorizeIntent(
      ref,
      "sendMessage",
      "run-A",
      "send-A",
      true,
      "a".repeat(64),
    );
    expect(intent).toEqual({
      operation: "sendMessage",
      requestId: "send-A",
      runId: "run-A",
      draftSha256: "a".repeat(64),
      ref,
    });
    expect(() =>
      conn.authorizeIntent(
        ref,
        "sendMessage",
        "run-A",
        "send-A",
        true,
        "b".repeat(64),
      ),
    ).toThrow("duplicate-request-or-limit");
    expect(() =>
      conn.registerVerifiedSession(
        {
          ...ref,
          sessionId: "session-C",
          token: "do-not-expose",
        } as HarnessSessionRef,
        "external",
        time,
      ),
    ).toThrow("unknown-or-missing-field");
    expect(
      () =>
        new HarnessPreviewConnection(
          {
            scope: { ...scope, token: "do-not-expose" } as HarnessScope,
            transportId: transport,
            consent: true,
            expiresAt: 100,
            capabilities: [],
          },
          () => 1,
        ),
    ).toThrow("unknown-or-missing-field");
  });
  it("separate authenticated account/worktree connections cannot reuse session IDs or late event authority", () => {
    const a = setup();
    a.accept(started, transport);
    const scopeB = {
      ...scope,
      accountId: "account-B",
      repoId: "repo-B",
      worktreeId: "tree-B",
      connectionId: "connection-B",
      generation: "gen-B",
    };
    const refB = { ...scopeB, sessionId: ref.sessionId },
      transportB = "fixture-transport-B";
    let now = 1;
    const b = new HarnessPreviewConnection(
      {
        scope: scopeB,
        transportId: transportB,
        consent: true,
        expiresAt: 100,
        capabilities: HARNESS_CAPABILITIES,
      },
      () => now,
    );
    b.handshake(
      { ...hello, scope: scopeB, transportId: transportB },
      transportB,
    );
    b.registerVerifiedSession(refB, "external", time);
    expect(b.accept(started, transportB)).toBe("rejected");
    expect(b.accept({ ...started, ...refB }, transportB)).toBe("accepted");
    expect(a.read(refB)).toBeNull();
    expect(
      b.accept(event(2, "run.ended", { state: "cancelled" }), transportB),
    ).toBe("rejected");
    expect(b.read(refB)?.session.state).toBe("working");
    now = 100;
    expect(b.read(refB)).toBeNull();
    expect(
      b.accept({ ...event(2, "heartbeat", {}), ...refB }, transportB),
    ).toBe("rejected");
  });
  it("exposes bounded edit signals, never Git-confirmed by adapter, and fails closed at connection memory budget", () => {
    const conn = setup();
    conn.accept(started, transport);
    expect(
      conn.accept(
        event(2, "edit.observed", { paths: ["src/a.ts"] }),
        transport,
      ),
    ).toBe("accepted");
    expect(conn.read(ref)?.recentEdits).toEqual([
      {
        eventId: "event-2",
        runId: "run-A",
        seq: 2,
        signal: "reported-observed",
        paths: ["src/a.ts"],
      },
    ]);
    const huge = "x".repeat(32768);
    let outcome: string = "accepted";
    for (let seq = 3; seq <= 100 && outcome === "accepted"; seq++)
      outcome = conn.accept(
        event(
          seq,
          "message.delta",
          { text: huge },
          { observedAt: new Date(Date.parse(time) + seq * 1000).toISOString() },
        ),
        transport,
      );
    expect(outcome).toBe("gap");
    expect(conn.read(ref)?.session.state).toBe("disconnected");
  });
  it("no agent event can authorize an arbitrary path, operation or reconnect after revoke/expiry", () => {
    const conn = setup();
    conn.accept(started, transport);
    for (const path of [
      "../secret",
      "/etc/shadow",
      "C:/secrets",
      "a\\b",
      "a/../b",
      "a//b",
    ])
      expect(() =>
        conn.accept(event(2, "edit.intent", { paths: [path] }), transport),
      ).toThrow("invalid-relative-path");
    conn.revoke();
    expect(conn.read(ref)).toBeNull();
    expect(conn.accept(event(2, "heartbeat", {}), transport)).toBe("rejected");
    expect(() => conn.handshake(hello, transport)).toThrow();
  });
  it("runs identical language-neutral synthetic JSONL reference trace without launching backend or claiming external sessions", () => {
    const reader = new HarnessJsonlReader();
    const frames = reader.push(
      readFileSync(
        path.resolve("src/lib/extensions/agent-harness-reference.jsonl"),
      ),
    );
    reader.finish();
    const conn = new HarnessPreviewConnection(
      {
        scope,
        transportId: transport,
        consent: true,
        expiresAt: 100,
        capabilities: HARNESS_CAPABILITIES,
      },
      () => 1,
    );
    expect(deliverHarnessFrame(conn, frames[0], transport)).toContain(
      "cancelRun",
    );
    conn.registerVerifiedSession(ref, "external", time);
    for (const frame of frames.slice(1, 5))
      expect(deliverHarnessFrame(conn, frame, transport)).toBe("accepted");
    conn.authorizeIntent(ref, "cancelRun", "run-A", "cancel-A", true);
    expect(deliverHarnessFrame(conn, frames[5], transport)).toBe("accepted");
    expect(conn.read(ref)?.session.state).toBe("working");
    expect(deliverHarnessFrame(conn, frames[6], transport)).toBe("accepted");
    expect(conn.read(ref)?.session.state).toBe("cancelled");
    expect(conn.read(ref)?.usage[0]).toMatchObject({
      input: 12,
      output: null,
      costUsd: null,
      source: "reported",
    });
  });
});
describe("existing native Hook read-only adapter", () => {
  const hookScope = {
    ...scope,
    adapterId: "builtin.codex-hook",
    accountId: "unverified-local-hook",
  };
  const hookGrant = (): BuiltinHookReadGrant => ({
    scope: hookScope,
    provider: "codex",
    checkoutPath: "/approved/checkout",
    commonGitDir: "/approved/repo/.git",
    consent: true,
    expiresAt: Date.now() + 10000,
    isCurrent: () => true,
  });
  const hookEvent = {
    provider: "codex",
    sessionId: "session-A",
    toolUseId: "tool-A",
    worktreePath: "/approved/checkout",
    paths: ["src/a.ts"],
    status: "pending",
    timestamp: 123,
  };
  it("only claimed metadata supported; absent OpenCode/Pi integration not misrepresented", () => {
    for (const provider of ["codex", "claude"] as const)
      expect(hookAdapterDescriptor(provider).supported).toEqual([
        "editActivity",
      ]);
    for (const kind of ["opencode", "pi", "custom"] as const)
      expect(previewHarnessAvailability(kind).status).toBe(
        "not-integrated-or-version-verified",
      );
    expect(() => previewHarnessAvailability("python" as never)).toThrow(
      "unsupported-harness-provider",
    );
  });
  it("normalizes exact native Hook snapshot, avoids usage/session state inference, rejects foreign checkout and ambiguous duplicate", () => {
    const g = hookGrant(),
      data = {
        scopeEnabled: true,
        events: [hookEvent, hookEvent, { ...hookEvent, provider: "claude" }],
      };
    const observed = normalizeBuiltinHookSnapshot(
      g,
      data,
      new Set(["src/a.ts"]),
    );
    expect(observed.sessions).toEqual([
      {
        sessionId: "session-A",
        lastSeenAt: 123,
        signal: "pending-reported",
        usage: "unknown",
        originalSessionVerified: false,
        files: [
          {
            path: "src/a.ts",
            status: "pending",
            timestamp: 123,
            gitConfirmed: true,
          },
        ],
      },
    ]);
    expect(() =>
      normalizeBuiltinHookSnapshot(
        g,
        { ...data, events: [{ ...hookEvent, worktreePath: "/foreign" }] },
        new Set(),
      ),
    ).toThrow("foreign-hook-checkout");
    expect(() =>
      normalizeBuiltinHookSnapshot(
        g,
        { ...data, events: [hookEvent, { ...hookEvent, status: "ended" }] },
        new Set(),
      ),
    ).toThrow("ambiguous-hook-tool-event");
    expect(() =>
      normalizeBuiltinHookSnapshot(
        g,
        { ...data, scopeEnabled: false },
        new Set(),
      ),
    ).toThrow("disabled-hook-scope-has-events");
  });
  it("real existing production invoke route reads only exact scoped repository and revalidates identity", async () => {
    invoke.mockReset();
    invoke
      .mockResolvedValueOnce("/approved/repo/.git")
      .mockResolvedValueOnce({ scopeEnabled: true, events: [hookEvent] })
      .mockResolvedValueOnce("/approved/repo/.git");
    const result = await readBuiltinHookSnapshot(hookGrant(), new Set());
    expect(invoke.mock.calls).toEqual([
      ["git_repo_identity", { repoPath: "/approved/checkout" }],
      ["agent_progress_read", { repoPath: "/approved/checkout" }],
      ["git_repo_identity", { repoPath: "/approved/checkout" }],
    ]);
    expect(result.sessions[0].files[0].gitConfirmed).toBe(false);
    invoke.mockReset();
    await expect(
      readBuiltinHookSnapshot({ ...hookGrant(), consent: false }, new Set()),
    ).rejects.toThrow("hook-consent-required");
    expect(invoke).not.toHaveBeenCalled();
    invoke
      .mockResolvedValueOnce("/approved/repo/.git")
      .mockResolvedValueOnce({ scopeEnabled: true, events: [hookEvent] })
      .mockResolvedValueOnce("/other/.git");
    await expect(
      readBuiltinHookSnapshot(hookGrant(), new Set()),
    ).rejects.toThrow("hook-repo-identity-changed");
    invoke.mockReset();
    let active = true;
    invoke
      .mockResolvedValueOnce("/approved/repo/.git")
      .mockImplementationOnce(async () => {
        active = false;
        return { scopeEnabled: true, events: [hookEvent] };
      });
    await expect(
      readBuiltinHookSnapshot(
        { ...hookGrant(), isCurrent: () => active },
        new Set(),
      ),
    ).rejects.toThrow("hook-consent-required");
    expect(invoke.mock.calls).toHaveLength(2);
  });
});

import { createChannelGate } from "@/lib/ai/stream-settle";
import { BuiltinTurnPreview } from "@/lib/extensions/agent-harness-legacy-turn";

describe("passive existing native run channel adapter", () => {
  const refC = {
    ...ref,
    adapterId: "builtin.codex-turn",
    accountId: "unverified-local-cli",
  };
  const refD = {
    ...ref,
    adapterId: "builtin.claude-turn",
    accountId: "unverified-local-cli",
  };
  const mk = (provider: "codex" | "claude", r: HarnessSessionRef) =>
    new BuiltinTurnPreview(
      {
        ref: r,
        runId: "turn-A",
        provider,
        mode: "session",
        approved: true,
        expiresAt: 100,
        isCurrent: () => true,
      },
      () => 1,
    );
  it("observes the actual existing channel gate, native session ID and terminal only; no raw transcript or cost invention", async () => {
    const mirror = mk("codex", refC);
    const gate = createChannelGate({
      deliver: (event) => {
        mirror.observe(refC, "turn-A", event);
      },
      boundMs: 10,
    });
    gate.onMessage({ kind: "nativeSession", id: "native-thread" });
    gate.onMessage({ kind: "delta", text: "SENSITIVE-RAW-TEXT" });
    gate.onMessage({ kind: "steeringReady", turnId: "native-turn" });
    expect(mirror.read()).toMatchObject({
      state: "working",
      nativeSessionId: "native-thread",
      originalExternalSessionVerified: false,
      steeringReady: true,
      sequence: "unavailable-in-legacy-channel",
    });
    const done = {
      kind: "done" as const,
      text: "SENSITIVE-FINAL-TEXT",
      costUsd: null,
      isError: false,
    };
    gate.onMessage(done);
    await gate.finish(done);
    mirror.settleNativeReturn(refC, "turn-A", done);
    gate.onMessage({ kind: "nativeSession", id: "late-thread" });
    expect(mirror.read()).toMatchObject({
      state: "completed",
      nativeSessionId: "native-thread",
      steeringReady: false,
      usage: { costUsd: null, costSource: "unknown", subAgentUsage: "unknown" },
    });
    expect(JSON.stringify(mirror.read())).not.toContain("SENSITIVE");
  });
  it("Claude reported cost remains reported; wrong run, wrong identity, cancellation ack, and revoked preview cannot affect another turn", () => {
    const a = mk("claude", refD),
      b = mk("codex", refC);
    expect(
      a.observe(refC, "turn-A", {
        kind: "error",
        message: "wrong-account",
        partialText: null,
        timedOut: false,
      }),
    ).toBe("ignored");
    expect(
      a.observe(refD, "wrong-turn", {
        kind: "done",
        text: "wrong-turn",
        costUsd: 99,
        isError: false,
      }),
    ).toBe("ignored");
    expect(a.read()?.state).toBe("working");
    expect(b.read()?.state).toBe("working");
    a.observe(refD, "turn-A", {
      kind: "done",
      text: "fixture",
      costUsd: 0.025,
      isError: false,
    });
    expect(a.read()?.usage).toEqual({
      costUsd: 0.025,
      costSource: "reported",
      inputTokens: null,
      outputTokens: null,
      subAgentUsage: "unknown",
    });
    expect(b.read()?.usage.costUsd).toBeNull();
    // Native result null is observed only when the already-running existing
    // function settles, not at the moment a cancel request is enqueued.
    expect(b.settleNativeReturn(refC, "turn-A", null)).toBe("accepted");
    expect(b.read()?.state).toBe("cancelled");
    expect(
      b.observe(refC, "turn-A", {
        kind: "done",
        text: "late",
        costUsd: 1,
        isError: false,
      }),
    ).toBe("ignored");
    b.revoke();
    expect(b.read()).toBeNull();
  });
});
