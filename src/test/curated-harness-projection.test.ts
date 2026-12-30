import assert from "node:assert/strict";
import { test } from "vitest";
import {
  CuratedProjectionSubscription,
  type CuratedRendererAcknowledgement,
  CuratedRendererAckSubscription,
  parseCuratedProjectionBinding,
  parseCuratedProjectionFrame,
  parseCuratedRendererPacket,
} from "@/lib/extensions/curated-harness-projection";

const binding = {
  subscriptionId: "10000000-0000-4000-8000-000000000001",
  runId: "20000000-0000-4000-8000-000000000001",
  generation: "2",
  provider: "pi",
};
const frame = (
  deliverySequence: number,
  nativeSequence: number,
  outcome: null | "completed" | "failed" | "cancelled" = null,
) => ({
  ...binding,
  deliverySequence,
  nativeSequence,
  assistantText: "normalized text",
  tools: [{ key: "a".repeat(64), category: "read", status: "completed" }],
  checkoutChanges: ["src/example.ts"],
  outcome,
});
function fixture() {
  let callback: ((frame: unknown) => void) | null = null;
  let stopped = 0,
    closed = 0;
  return {
    source: {
      async open() {
        return {
          binding,
          listen(cb: (frame: unknown) => void) {
            callback = cb;
            return () => {
              stopped++;
              callback = null;
            };
          },
          close() {
            closed++;
          },
        };
      },
    },
    emit(v: unknown) {
      callback?.(v);
    },
    counts() {
      return [stopped, closed];
    },
  };
}
test("accepts exact normalized Pi frames, duplicates are idempotent, terminal only native outcome", async () => {
  const f = fixture(),
    sub = new CuratedProjectionSubscription(),
    seen: unknown[] = [];
  await sub.start(f.source, (s) => {
    seen.push(s);
    s.assistantText = "mutated outside";
  });
  f.emit(frame(1, 3));
  f.emit(frame(1, 3));
  assert.equal(seen.length, 1);
  assert.equal(sub.read()?.assistantText, "normalized text");
  assert.equal(sub.read()?.outcome, null);
  f.emit(frame(2, 7, "completed"));
  assert.equal(seen.length, 2);
  assert.equal(sub.read()?.outcome, "completed");
  f.emit(frame(3, 8));
  await Promise.resolve();
  assert.equal(sub.read(), null);
  assert.deepEqual(f.counts(), [1, 1]);
});
test("foreign run, generation and subscription never alter exact owner route", async () => {
  const f = fixture(),
    sub = new CuratedProjectionSubscription(),
    seen: unknown[] = [];
  await sub.start(f.source, (s) => seen.push(s));
  for (const change of [
    { generation: "3" },
    { subscriptionId: "30000000-0000-4000-8000-000000000001" },
    { runId: "40000000-0000-4000-8000-000000000001" },
    { provider: "opencode" },
  ])
    f.emit({ ...frame(1, 1), ...change, untrustedExtra: "ignored foreign" });
  assert.equal(seen.length, 0);
  assert.deepEqual(f.counts(), [0, 0]);
  f.emit(frame(1, 4));
  assert.equal(seen.length, 1);
  f.emit({ ...frame(1, 4), assistantText: "conflicting duplicate" });
  await Promise.resolve();
  assert.deepEqual(f.counts(), [1, 1]);
});
test("gaps and nonmonotonic provider sequence fail closed, no false terminal", async () => {
  const f = fixture(),
    sub = new CuratedProjectionSubscription();
  await sub.start(f.source, () => {
    /* Intentionally no observation callback in this fixture. */
  });
  f.emit(frame(1, 10));
  f.emit(frame(3, 11, "completed"));
  assert.equal(sub.read(), null);
  await Promise.resolve();
  assert.deepEqual(f.counts(), [1, 1]);
  const g = fixture(),
    u = new CuratedProjectionSubscription();
  await u.start(g.source, () => {
    /* Intentionally no observation callback in this fixture. */
  });
  g.emit(frame(1, 2));
  g.emit(frame(2, 2, "cancelled"));
  assert.equal(u.read(), null);
});
test("strict normalized fields, bounded text paths and duplicate tool identities", () => {
  assert.throws(() =>
    parseCuratedProjectionBinding({ ...binding, generation: "01" }),
  );
  assert.throws(() =>
    parseCuratedProjectionBinding({
      ...binding,
      generation: "18446744073709551616",
    }),
  );
  for (const change of [
    { provider: "codex" },
    { nativeSequence: 1025 },
    { assistantText: "x".repeat(65537) },
    { checkoutChanges: ["../secret"] },
    { checkoutChanges: ["/secret"] },
    { checkoutChanges: ["C:\\secret"] },
    { outcome: "done" },
    { credentials: "secret" },
    { tools: [frame(1, 1).tools[0], frame(1, 1).tools[0]] },
  ])
    assert.throws(() =>
      parseCuratedProjectionFrame({ ...frame(1, 1), ...change }),
    );
  assert.equal(
    parseCuratedProjectionFrame({
      ...frame(1, 1),
      provider: "opencode",
      checkoutChanges: null,
      outcome: "failed",
    }).outcome,
    "failed",
  );
});
test("dispose before native open resolves closes exact owner without registering a callback", async () => {
  let release: (
    value: Awaited<ReturnType<ReturnType<typeof fixture>["source"]["open"]>>,
  ) => void = () => {
    /* Intentionally no observation callback in this fixture. */
  };
  const f = fixture(),
    sub = new CuratedProjectionSubscription();
  const pending = sub.start(
    {
      open: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    },
    () => {
      throw new Error("unexpected callback");
    },
  );
  await sub.dispose();
  release(await f.source.open());
  await pending;
  assert.deepEqual(f.counts(), [0, 1]);
  assert.equal(sub.read(), null);
});

const packet = (
  deliverySequence: number,
  nativeSequence: number,
  outcome: null | "completed" | "failed" | "cancelled" = null,
) => ({
  frame: frame(deliverySequence, nativeSequence, outcome),
  acknowledgement: {
    ...binding,
    deliverySequence,
    nativeSequence,
    nonce: `50000000-0000-4000-8000-${String(deliverySequence).padStart(12, "0")}`,
  },
});
function rendererFixture(
  ack: (value: CuratedRendererAcknowledgement) => void | Promise<void>,
) {
  let callback: ((packet: unknown) => void) | null = null;
  let closed = 0,
    stopped = 0;
  const acknowledgements: CuratedRendererAcknowledgement[] = [];
  return {
    source: {
      async open() {
        return {
          binding,
          listen(cb: (packet: unknown) => void) {
            callback = cb;
            return () => {
              stopped++;
              callback = null;
            };
          },
          acknowledge(receipt: CuratedRendererAcknowledgement) {
            acknowledgements.push(receipt);
            return ack(receipt);
          },
          close() {
            closed++;
          },
        };
      },
    },
    emit(value: unknown) {
      callback?.(value);
    },
    acknowledgements,
    counts() {
      return [stopped, closed];
    },
  };
}
test("renderer exact ack occurs only after callback, no ack on reentrant send or while pending", async () => {
  let resolveAck: () => void = () => {
    throw new Error("missing pending ack");
  };
  const f = rendererFixture(
    () =>
      new Promise<void>((resolve) => {
        resolveAck = resolve;
      }),
  );
  const sub = new CuratedRendererAckSubscription();
  const seen: number[] = [];
  await sub.start(f.source, (s) => {
    seen.push(s.deliverySequence);
    if (s.deliverySequence === 1) {
      f.emit(packet(1, 2)); // Even synchronous duplicate during callback cannot ack.
      assert.equal(f.acknowledgements.length, 0);
    }
  });
  f.emit(packet(1, 2));
  assert.deepEqual(seen, [1]);
  assert.equal(f.acknowledgements.length, 1);
  f.emit(packet(1, 2));
  f.emit(packet(2, 4, "completed"));
  assert.deepEqual(seen, [1]);
  assert.equal(f.acknowledgements.length, 1);
  resolveAck();
  await Promise.resolve();
  f.emit(packet(2, 4, "completed"));
  assert.deepEqual(seen, [1, 2]);
  assert.equal(sub.read()?.outcome, "completed");
  assert.equal(f.acknowledgements.length, 2);
  resolveAck();
  await Promise.resolve();
  f.emit(packet(2, 4, "completed"));
  assert.equal(f.acknowledgements.length, 2);
});
test("failed renderer ack remains pending, exact duplicate retries without redisplay", async () => {
  let attempts = 0;
  const f = rendererFixture(() => {
    attempts++;
    if (attempts === 1)
      return Promise.reject(new Error("native not acknowledged"));
  });
  const sub = new CuratedRendererAckSubscription();
  let displayed = 0;
  await sub.start(f.source, () => {
    displayed++;
  });
  const terminal = packet(1, 4, "failed");
  f.emit(terminal);
  await Promise.resolve();
  f.emit(terminal);
  await Promise.resolve();
  assert.equal(displayed, 1);
  assert.equal(attempts, 2);
  assert.equal(sub.read()?.outcome, "failed");
  f.emit({
    ...terminal,
    acknowledgement: {
      ...terminal.acknowledgement,
      nonce: "60000000-0000-4000-8000-000000000002",
    },
  });
  await Promise.resolve();
  assert.equal(attempts, 2);
  assert.deepEqual(f.counts(), [1, 1]);
});
test("foreign packets, malformed receipt, failed callback and closed subscription never acknowledge", async () => {
  const f = rendererFixture(() => {
    throw new Error("must not ack");
  });
  const sub = new CuratedRendererAckSubscription();
  await sub.start(f.source, () => {
    throw new Error("callback not accepted");
  });
  const p = packet(1, 3, "completed");
  f.emit({ ...p, frame: { ...p.frame, generation: "7" } });
  assert.deepEqual(f.counts(), [0, 0]);
  assert.equal(f.acknowledgements.length, 0);
  f.emit(p);
  await Promise.resolve();
  assert.equal(f.acknowledgements.length, 0);
  assert.deepEqual(f.counts(), [1, 1]);
  f.emit(p);
  assert.equal(f.acknowledgements.length, 0);
  const other = rendererFixture(() => {
    throw new Error("must not ack");
  });
  const u = new CuratedRendererAckSubscription();
  await u.start(other.source, () => {
    throw new Error("malformed callback");
  });
  other.emit({
    ...p,
    acknowledgement: {
      ...p.acknowledgement,
      runId: "70000000-0000-4000-8000-000000000001",
    },
  });
  await Promise.resolve();
  assert.equal(other.acknowledgements.length, 0);
  assert.deepEqual(other.counts(), [1, 1]);
  for (const change of [
    { nonce: "nope" },
    { nativeSequence: 5 },
    { deliverySequence: 2 },
    { extra: true },
  ]) {
    assert.throws(() =>
      parseCuratedRendererPacket({
        ...p,
        acknowledgement: { ...p.acknowledgement, ...change },
      }),
    );
  }
});

test("asynchronous renderer callback resolves before any ack, rejection does not consume terminal", async () => {
  let finish: () => void = () => {
    throw new Error("missing callback");
  };
  let rejectCallback: () => void = () => {
    throw new Error("missing callback");
  };
  const f = rendererFixture(() => {
    /* This fixture accepts the acknowledgment without any additional action. */
  });
  const sub = new CuratedRendererAckSubscription();
  let callbacks = 0;
  await sub.start(f.source, () => {
    callbacks++;
    return new Promise<void>((resolve) => {
      finish = resolve;
    });
  });
  const p = packet(1, 8, "completed");
  f.emit(p);
  f.emit(p);
  assert.equal(callbacks, 1);
  assert.equal(f.acknowledgements.length, 0);
  finish();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(f.acknowledgements.length, 1);
  const g = rendererFixture(() => {
    throw new Error("must not ack");
  });
  const u = new CuratedRendererAckSubscription();
  await u.start(
    g.source,
    () =>
      new Promise<void>((_, reject) => {
        rejectCallback = () => reject(new Error("render failed"));
      }),
  );
  g.emit(p);
  assert.equal(g.acknowledgements.length, 0);
  rejectCallback();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(g.acknowledgements.length, 0);
  assert.deepEqual(g.counts(), [1, 1]);
});
