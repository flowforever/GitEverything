import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, it } from "vitest";
import { HarnessJsonlReader } from "@/lib/extensions/agent-harness-contract";
import { HarnessPreviewConnection } from "@/lib/extensions/agent-harness-preview";

it("actual dependency-free Python fixture enters the Core v1 JSONL decoder and scoped host ledger", () => {
  // Fixed test-only script, no provider, no app/worker/native process launch.
  const script = path.resolve(
    process.cwd(),
    "packages/plugin-sdk/harness-reference.py",
  );
  const bytes = execFileSync(
    process.platform === "win32" ? "python" : "python3",
    [script, "--emit-fixture"],
    {
      timeout: 5000,
      maxBuffer: 4 * 1024 * 1024,
    },
  );
  const reader = new HarnessJsonlReader();
  const frames = [
    ...reader.push(bytes.subarray(0, 29)),
    ...reader.push(bytes.subarray(29, 97)),
    ...reader.push(bytes.subarray(97)),
  ];
  reader.finish();
  expect(frames).toHaveLength(8);
  const hello = frames[0];
  if (hello.type !== "hello") throw new Error("missing fixture handshake");
  const fixedScope = {
    adapterId: "fixture.cross-language",
    connectionId: "connection-A",
    accountId: "account-A",
    repoId: "repo-A",
    worktreeId: "tree-A",
    generation: "gen-A",
  };
  expect(hello.scope).toEqual(fixedScope);
  expect(hello.transportId).toBe("transport-A");
  const ref = { ...fixedScope, sessionId: "session-A" };
  const host = new HarnessPreviewConnection(
    {
      scope: fixedScope,
      transportId: "transport-A",
      consent: true,
      expiresAt: 100,
      capabilities: [
        "startSession",
        "subscribeEvents",
        "sendMessage",
        "cancelRun",
      ],
    },
    () => 1,
  );
  expect(host.handshake(hello, "transport-A")).toEqual([
    "startSession",
    "subscribeEvents",
    "sendMessage",
    "cancelRun",
  ]);
  host.registerVerifiedSession(
    ref,
    "host-launched",
    "2026-01-01T00:00:00.000Z",
  );
  const expected = [
    "run.started",
    "received",
    "message.delta",
    "handled",
    "received",
    "handled",
    "run.ended",
  ];
  expect(
    frames
      .slice(1)
      .map((frame) =>
        frame.type === "event"
          ? frame.kind
          : frame.type === "receipt"
            ? frame.state
            : "unexpected",
      ),
  ).toEqual(expected);
  for (const frame of frames.slice(1)) {
    if (frame.type === "event") {
      expect(host.accept(frame, "transport-A")).toBe("accepted");
      if (frame.kind === "message.delta")
        expect(frame.payload.text).toBe("Synthetic 你好 🧪\nSecond line");
    } else if (frame.type === "receipt") {
      if (frame.state === "received") {
        host.authorizeIntent(
          ref,
          frame.operation,
          "run-A",
          frame.requestId,
          true,
          frame.operation === "cancelRun" ? null : "a".repeat(64),
        );
      }
      expect(host.acceptReceipt(frame, "transport-A")).toBe("accepted");
      expect(host.read(ref)?.session.state).toBe("working");
    } else throw new Error("unexpected second handshake");
  }
  expect(host.read(ref)?.session.state).toBe("cancelled");
  expect(host.read(ref)?.lastSeq).toBe(3);
  expect(host.receipt(ref, "send-A")?.state).toBe("handled");
  expect(host.receipt(ref, "cancel-A")?.state).toBe("handled");
});
