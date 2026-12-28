import { describe, expect, it } from "vitest";
import {
  type HostProjectedObservation,
  type PassiveProvider,
  type PassiveProviderBoundRun,
  type PassiveSignal,
  passiveProviderAvailability,
  projectPassiveProviderEvent,
} from "@/lib/extensions/agent-harness-passive-adapter";
import { HarnessPreviewConnection } from "@/lib/extensions/agent-harness-preview";

const instant = "2026-01-01T00:00:00.000Z";
const fixture = (provider: PassiveProvider): PassiveProviderBoundRun => ({
  provider,
  ref: {
    adapterId: `fixture.${provider}`,
    connectionId: "connection-A",
    accountId: "account-A",
    repoId: "repo-A",
    worktreeId: "tree-A",
    generation: "generation-A",
    sessionId: "session-A",
  },
  runId: "run-A",
  transportId: "transport-A",
});
function observed(
  bound: PassiveProviderBoundRun,
  seq: number,
  signal: PassiveSignal,
): HostProjectedObservation {
  return {
    ...bound,
    signal,
    observedAt: instant,
    seq,
    eventId: `event-${seq}`,
  };
}
function connection(bound: PassiveProviderBoundRun) {
  const caps = ["subscribeEvents", "readExistingSession"] as const;
  const { sessionId: _sessionId, ...scope } = bound.ref;
  const conn = new HarnessPreviewConnection(
    {
      scope,
      transportId: bound.transportId,
      consent: true,
      expiresAt: 20,
      capabilities: caps,
    },
    () => 1,
  );
  conn.handshake(
    {
      type: "hello",
      protocolVersion: 1,
      scope,
      transportId: bound.transportId,
      capabilities: caps,
    },
    bound.transportId,
  );
  conn.registerVerifiedSession(bound.ref, "external", instant);
  return conn;
}
describe("offline passive provider projection (no real provider transport)", () => {
  it("advertises no actual provider capability for OpenCode or Pi; retired Python is rejected", () => {
    for (const provider of ["opencode", "pi"] as const) {
      expect(passiveProviderAvailability(provider).available).toEqual([]);
      expect(passiveProviderAvailability(provider).reason).toBe(
        "installed-version-and-host-transport-unverified",
      );
    }
    expect(() =>
      passiveProviderAvailability("python" as PassiveProvider),
    ).toThrow("unsupported-passive-provider");
    const retired = fixture("python" as PassiveProvider);
    expect(() =>
      projectPassiveProviderEvent(
        retired,
        observed(retired, 1, { type: "agent_start" }),
      ),
    ).toThrow("unsupported-passive-provider");
  });

  it("OpenCode inbox/idle is not terminal; explicit same execution interruption is", () => {
    const bound = fixture("opencode"),
      conn = connection(bound);
    const send = (seq: number, signal: PassiveSignal) => {
      const frame = projectPassiveProviderEvent(
        bound,
        observed(bound, seq, signal),
      );
      return frame ? conn.accept(frame, bound.transportId) : null;
    };
    expect(send(1, { type: "session.execution.started" })).toBe("accepted");
    expect(send(2, { type: "session.inbox.enqueued" })).toBeNull();
    expect(send(2, { type: "session.inbox.delivered" })).toBeNull();
    expect(send(2, { type: "session.idle" })).toBeNull();
    expect(conn.read(bound.ref)?.session.state).toBe("working");
    expect(
      send(2, { type: "assistant_text_delta", text: "fixture output" }),
    ).toBe("accepted");
    expect(send(3, { type: "session.execution.interrupted" })).toBe("accepted");
    expect(conn.read(bound.ref)?.session.state).toBe("cancelled");
    expect(send(4, { type: "assistant_text_delta", text: "late" })).toBe(
      "stale",
    );
    expect(conn.read(bound.ref)?.session.state).toBe("cancelled");
  });

  it("Pi prompt response and agent_end do not settle retries/follow-up", () => {
    const bound = fixture("pi"),
      conn = connection(bound);
    const send = (seq: number, signal: PassiveSignal) => {
      const frame = projectPassiveProviderEvent(
        bound,
        observed(bound, seq, signal),
      );
      return frame ? conn.accept(frame, bound.transportId) : null;
    };
    expect(send(1, { type: "agent_start" })).toBe("accepted");
    expect(send(2, { type: "prompt_response" })).toBeNull();
    expect(send(2, { type: "agent_end" })).toBeNull();
    expect(conn.read(bound.ref)?.session.state).toBe("working");
    expect(send(2, { type: "assistant_text_delta", text: "retry" })).toBe(
      "accepted",
    );
    expect(send(3, { type: "agent_settled", outcome: "completed" })).toBe(
      "accepted",
    );
    expect(conn.read(bound.ref)?.session.state).toBe("completed");
  });

  it("OpenCode explicit fixture terminal is accepted, duplicate and foreign run are not new work", () => {
    const bound = fixture("opencode"),
      conn = connection(bound);
    const start = projectPassiveProviderEvent(
      bound,
      observed(bound, 1, { type: "session.execution.started" }),
    );
    expect(conn.accept(start, bound.transportId)).toBe("accepted");
    expect(conn.accept(start, bound.transportId)).toBe("duplicate");
    const gapConn = connection(bound);
    expect(gapConn.accept(start, bound.transportId)).toBe("accepted");
    const gap = projectPassiveProviderEvent(
      bound,
      observed(bound, 3, { type: "assistant_text_delta", text: "gap" }),
    );
    expect(gapConn.accept(gap, bound.transportId)).toBe("gap");
    expect(gapConn.read(bound.ref)?.session.state).not.toBe("completed");
    const foreign = observed(bound, 2, {
      type: "session.execution.failed",
    });
    expect(() =>
      projectPassiveProviderEvent(bound, { ...foreign, runId: "run-B" }),
    ).toThrow("passive-run-unverified");
    for (const field of [
      "adapterId",
      "connectionId",
      "accountId",
      "repoId",
      "worktreeId",
      "generation",
      "sessionId",
    ] as const) {
      expect(() =>
        projectPassiveProviderEvent(bound, {
          ...foreign,
          ref: { ...bound.ref, [field]: "foreign-ID" },
        }),
      ).toThrow("passive-run-unverified");
    }
    expect(() =>
      projectPassiveProviderEvent(bound, { ...foreign, provider: "pi" }),
    ).toThrow("passive-run-unverified");
    expect(() =>
      projectPassiveProviderEvent(bound, {
        ...foreign,
        transportId: "transport-B",
      }),
    ).toThrow();
    expect(
      conn.accept(
        projectPassiveProviderEvent(bound, foreign),
        bound.transportId,
      ),
    ).toBe("accepted");
    expect(conn.read(bound.ref)?.session.state).toBe("failed");
  });

  it("rejects non-provider signals, extra fields and invented terminal outcomes", () => {
    const bound = fixture("pi");
    expect(() =>
      projectPassiveProviderEvent(
        bound,
        observed(bound, 0, { type: "agent_end" }),
      ),
    ).toThrow("invalid-passive-sequence");
    expect(() =>
      projectPassiveProviderEvent(bound, {
        ...observed(bound, 1, { type: "agent_end" }),
        observedAt: "bad",
      }),
    ).toThrow();
    expect(() =>
      projectPassiveProviderEvent(
        bound,
        observed(bound, 1, { type: "session.execution.started" }),
      ),
    ).toThrow("unsupported-passive-signal");
    expect(() =>
      projectPassiveProviderEvent(
        bound,
        observed(bound, 1, {
          type: "agent_settled",
          outcome: "completed",
          extra: true,
        } as PassiveSignal),
      ),
    ).toThrow("invalid-passive-signal");
    expect(() =>
      projectPassiveProviderEvent(
        bound,
        observed(bound, 1, {
          type: "agent_settled",
          outcome: "unknown",
        } as unknown as PassiveSignal),
      ),
    ).toThrow();
  });
});
