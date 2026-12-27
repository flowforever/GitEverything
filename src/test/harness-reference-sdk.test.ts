import { describe, expect, it } from "vitest";
import {
  HARNESS_CAPABILITIES,
  HarnessJsonlReader,
  type HarnessScope,
  validateHarnessFrame,
} from "@/lib/extensions/agent-harness-contract";
import { HarnessPreviewConnection } from "@/lib/extensions/agent-harness-preview";
import {
  createHarnessReference,
  type ReferenceBinding,
  type ReferenceCapability,
  HARNESS_CAPABILITIES as SDK_CAPABILITIES,
} from "../../packages/plugin-sdk/harness-reference.mjs";

const scope: HarnessScope = {
  adapterId: "fixture.sdk",
  connectionId: "connection-A",
  accountId: "account-A",
  repoId: "repo-A",
  worktreeId: "tree-A",
  generation: "gen-A",
};
const binding: ReferenceBinding = {
  ref: { ...scope, sessionId: "session-A" },
  transportId: "transport-A",
  runId: "run-A",
};
const caps: ReferenceCapability[] = [
  "startSession",
  "subscribeEvents",
  "sendMessage",
  "cancelRun",
];
const time = "2026-01-01T00:00:00.000Z";

describe("Developer SDK reference interoperates with actual Core v1 parser and ledger", () => {
  it("exact declaration roster and frames through real JSONL parser, host intersection, scoped request, cancel receipt and terminal", () => {
    expect(SDK_CAPABILITIES).toEqual(HARNESS_CAPABILITIES);
    const adapter = createHarnessReference(binding, caps);
    const host = new HarnessPreviewConnection(
      {
        scope,
        transportId: binding.transportId,
        consent: true,
        expiresAt: 100,
        capabilities: caps.filter((cap) => cap !== "sendMessage"),
      },
      () => 1,
    );
    const decode = (frame: unknown) => {
      const reader = new HarnessJsonlReader();
      const encoded = new TextEncoder().encode(JSON.stringify(frame) + "\n");
      expect(reader.push(encoded.slice(0, 10))).toEqual([]);
      const result = reader.push(encoded.slice(10));
      reader.finish();
      expect(result).toHaveLength(1);
      return result[0];
    };
    expect(
      host.handshake(decode(adapter.hello()), binding.transportId),
    ).toEqual(["startSession", "subscribeEvents", "cancelRun"]);
    host.registerVerifiedSession(binding.ref, "host-launched", time);
    const event = (observation: Parameters<typeof adapter.event>[1]) =>
      host.accept(
        decode(adapter.event(binding, observation)),
        binding.transportId,
      );
    expect(event({ kind: "run.started", payload: {}, observedAt: time })).toBe(
      "accepted",
    );
    expect(
      event({
        kind: "message.delta",
        payload: { text: "synthetic" },
        observedAt: time,
      }),
    ).toBe("accepted");
    expect(() =>
      host.authorizeIntent(
        binding.ref,
        "sendMessage",
        binding.runId,
        "s",
        true,
        "a".repeat(64),
      ),
    ).toThrow();
    const intent = host.authorizeIntent(
      binding.ref,
      "cancelRun",
      binding.runId,
      "cancel-A",
      true,
    );
    adapter.registerRequest(binding, {
      operation: intent.operation as "cancelRun",
      requestId: intent.requestId,
      draftSha256: null,
    });
    const receipt = adapter.receipt(binding, {
      operation: "cancelRun",
      requestId: "cancel-A",
      state: "handled",
    });
    expect(host.acceptReceipt(decode(receipt), binding.transportId)).toBe(
      "accepted",
    );
    expect(host.read(binding.ref)?.session.state).toBe("working");
    expect(
      event({
        kind: "error",
        payload: { code: "synthetic" },
        observedAt: time,
      }),
    ).toBe("accepted");
    expect(host.read(binding.ref)?.session.state).toBe("working");
    expect(
      event({
        kind: "run.ended",
        payload: { state: "cancelled" },
        observedAt: time,
      }),
    ).toBe("accepted");
    expect(host.read(binding.ref)?.session.state).toBe("cancelled");
    expect(host.read(binding.ref)?.lastSeq).toBe(4);
    expect(() =>
      host.accept(
        { ...receipt, type: "event", payload: {} },
        binding.transportId,
      ),
    ).toThrow();
  });
  it("encoder cannot register actual host session or grant capabilities; Core still rejects foreign transport or no host grant", () => {
    const adapter = createHarnessReference(binding, caps);
    const host = new HarnessPreviewConnection(
      {
        scope,
        transportId: binding.transportId,
        consent: true,
        expiresAt: 100,
        capabilities: [],
      },
      () => 1,
    );
    const hello = adapter.hello();
    expect(() =>
      host.handshake(validateHarnessFrame(hello), "foreign"),
    ).toThrow();
    expect(host.handshake(hello, binding.transportId)).toEqual([]);
    expect(() =>
      host.registerVerifiedSession(binding.ref, "host-launched", time),
    ).toThrow("session-capability-unavailable");
    const frame = adapter.event(binding, {
      kind: "run.started",
      payload: {},
      observedAt: time,
    });
    expect(host.accept(validateHarnessFrame(frame), binding.transportId)).toBe(
      "rejected",
    );
  });
});
